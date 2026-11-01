from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..core.database import get_db
from ..core.deps import get_current_user, require_role
from ..services.audit import log_event
from ..services.notify import notify_users
from ..services.rules import (
    validate_group_size, validate_member_batch_against_group, validate_same_batch,
)

router = APIRouter(prefix="/groups", tags=["groups"])

MANAGERS = (models.UserRole.coordinator, models.UserRole.admin)


def _get_group_or_404(group_id: int, db: Session) -> models.Group:
    group = db.query(models.Group).filter(models.Group.id == group_id).first()
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")
    return group


def _get_profile_or_404(profile_id: int, db: Session) -> models.StudentProfile:
    profile = db.query(models.StudentProfile).filter(models.StudentProfile.id == profile_id).first()
    if not profile:
        raise HTTPException(status_code=404, detail=f"Student profile {profile_id} not found")
    return profile


def _in_other_live_group(student_id: int, db: Session, exclude_group_id: Optional[int] = None) -> bool:
    q = (
        db.query(models.GroupMember)
        .join(models.Group, models.GroupMember.group_id == models.Group.id)
        .filter(
            models.GroupMember.student_id == student_id,
            models.Group.status.in_([models.GroupStatus.draft, models.GroupStatus.needs_review, models.GroupStatus.active]),
        )
    )
    if exclude_group_id is not None:
        q = q.filter(models.GroupMember.group_id != exclude_group_id)
    return q.first() is not None


def _can_view_group(user: models.User, group: models.Group, db: Session) -> bool:
    if user.role in MANAGERS:
        return True
    if user.role == models.UserRole.teacher:
        teacher = db.query(models.TeacherProfile).filter(models.TeacherProfile.user_id == user.id).first()
        return bool(teacher and teacher.id == group.mentor_id)
    if user.role == models.UserRole.student:
        student = db.query(models.StudentProfile).filter(models.StudentProfile.user_id == user.id).first()
        return bool(student and any(m.student_id == student.id for m in group.members))
    return False


@router.post("", response_model=schemas.GroupOut, status_code=201)
def create_group(
    payload: schemas.GroupCreate,
    user: models.User = Depends(require_role(*MANAGERS)),
    db: Session = Depends(get_db),
):
    if not payload.batch.strip():
        raise HTTPException(status_code=400, detail="A standard group must have a batch")
    profiles = [_get_profile_or_404(sid, db) for sid in payload.member_student_ids]
    try:
        validate_group_size(len(profiles))
        validate_same_batch(profiles)
        for p in profiles:
            validate_member_batch_against_group(p.batch, payload.batch)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    for p in profiles:
        if _in_other_live_group(p.id, db):
            raise HTTPException(status_code=400, detail=f"Student {p.id} is already in another live group")
    if payload.mentor_id is not None and not db.query(models.TeacherProfile).filter(
            models.TeacherProfile.id == payload.mentor_id).first():
        raise HTTPException(status_code=404, detail="Mentor not found")

    status = models.GroupStatus.needs_review if len(profiles) < 4 else models.GroupStatus.draft
    group = models.Group(
        name=payload.name, batch=payload.batch, academic_year=payload.academic_year,
        semester=payload.semester,
        division=payload.division, mentor_id=payload.mentor_id,
        created_by_id=user.id, status=status,
    )
    db.add(group)
    db.flush()
    for i, p in enumerate(profiles):
        db.add(models.GroupMember(group_id=group.id, student_id=p.id, is_leader=(i == 0)))
    db.commit()
    db.refresh(group)
    log_event(user.id, "group_create", "group", group.id, {"members": len(profiles), "status": status.value})
    return group


@router.post("/generate", response_model=List[schemas.GroupOut], status_code=201)
def generate_groups(
    payload: schemas.GroupCreate,
    user: models.User = Depends(require_role(*MANAGERS)),
    db: Session = Depends(get_db),
):
    """Auto-generates groups of exactly 4 from the ungrouped roster of one
    batch (same year + branch + batch). Leftovers that cannot fill a group
    of 4 are returned as one needs_review group for coordinator review —
    never a group larger than 4, never a mixed batch."""
    if not payload.batch.strip():
        raise HTTPException(status_code=400, detail="Generation requires a batch")
    candidates = (
        db.query(models.StudentProfile)
        .filter(models.StudentProfile.batch == payload.batch)
        .order_by(models.StudentProfile.id)
        .all()
    )
    if payload.division:
        candidates = [c for c in candidates if c.division == payload.division]
    free = [c for c in candidates if not _in_other_live_group(c.id, db)]
    if len(free) < 1:
        raise HTTPException(status_code=400, detail="No ungrouped students in this batch")

    created = []
    index = 0
    group_no = 1
    while index < len(free):
        chunk = free[index:index + 4]
        index += 4
        status = models.GroupStatus.draft if len(chunk) == 4 else models.GroupStatus.needs_review
        group = models.Group(
            name=f"{payload.name} {group_no}" if payload.name else f"Batch {payload.batch} — Group {group_no}",
            batch=payload.batch, academic_year=payload.academic_year,
            division=payload.division, mentor_id=payload.mentor_id,
            created_by_id=user.id, status=status,
        )
        db.add(group)
        db.flush()
        for i, p in enumerate(chunk):
            db.add(models.GroupMember(group_id=group.id, student_id=p.id, is_leader=(i == 0)))
        created.append(group)
        group_no += 1
    db.commit()
    for g in created:
        db.refresh(g)
    log_event(user.id, "group_generate", "group", None, {"batch": payload.batch, "groups": len(created)})
    return created


@router.get("", response_model=List[schemas.GroupOut])
def list_groups(
    status: Optional[str] = None,
    batch: Optional[str] = None,
    year_of_study: Optional[str] = None,
    user: models.User = Depends(require_role(
        models.UserRole.coordinator, models.UserRole.admin, models.UserRole.teacher)),
    db: Session = Depends(get_db),
):
    """Mentor scoping is unchanged (teachers see only their own groups).
    year_of_study filters by members' year of study (StudentProfile.year) —
    groups carry no year column, and this is NOT the academic session
    (Group.academic_year, e.g. "2026-2027")."""
    q = db.query(models.Group)
    if user.role == models.UserRole.teacher:
        teacher = db.query(models.TeacherProfile).filter(models.TeacherProfile.user_id == user.id).first()
        if not teacher:
            return []
        q = q.filter(models.Group.mentor_id == teacher.id)
    if status:
        q = q.filter(models.Group.status == status)
    if batch:
        q = q.filter(models.Group.batch == batch)
    if year_of_study:
        member_group_ids = (
            db.query(models.GroupMember.group_id)
            .join(models.StudentProfile, models.StudentProfile.id == models.GroupMember.student_id)
            .filter(models.StudentProfile.year == year_of_study)
            .subquery()
        )
        q = q.filter(models.Group.id.in_(member_group_ids))
    return q.order_by(models.Group.created_at.desc()).all()


@router.get("/mine", response_model=List[schemas.GroupOut])
def my_groups(
    user: models.User = Depends(require_role(models.UserRole.student)),
    db: Session = Depends(get_db),
):
    student = db.query(models.StudentProfile).filter(models.StudentProfile.user_id == user.id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student profile not found")
    return (
        db.query(models.Group)
        .join(models.GroupMember, models.GroupMember.group_id == models.Group.id)
        .filter(models.GroupMember.student_id == student.id)
        .order_by(models.Group.created_at.desc())
        .all()
    )


@router.get("/{group_id}", response_model=schemas.GroupOut)
def get_group(group_id: int, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    group = _get_group_or_404(group_id, db)
    if not _can_view_group(user, group, db):
        raise HTTPException(status_code=403, detail="You cannot view this group")
    return group


@router.post("/{group_id}/members", response_model=schemas.GroupOut)
def add_group_member(
    group_id: int,
    payload: schemas.AddMemberRequest,
    user: models.User = Depends(require_role(*MANAGERS)),
    db: Session = Depends(get_db),
):
    group = _get_group_or_404(group_id, db)
    if group.status == models.GroupStatus.archived:
        raise HTTPException(status_code=400, detail="Archived groups cannot be changed")
    profile = _get_profile_or_404(payload.student_id, db)
    if any(m.student_id == profile.id for m in group.members):
        raise HTTPException(status_code=400, detail="Student is already in this group")
    try:
        validate_group_size(len(group.members) + 1)
        validate_member_batch_against_group(profile.batch, group.batch)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if _in_other_live_group(profile.id, db, exclude_group_id=group.id):
        raise HTTPException(status_code=400, detail="Student is already in another live group")
    db.add(models.GroupMember(group_id=group.id, student_id=profile.id, is_leader=False))
    db.commit()
    db.refresh(group)
    log_event(user.id, "group_member_add", "group", group.id, {"student_id": profile.id})
    return group


@router.delete("/{group_id}/members/{student_id}", response_model=schemas.GroupOut)
def remove_group_member(
    group_id: int,
    student_id: int,
    user: models.User = Depends(require_role(*MANAGERS)),
    db: Session = Depends(get_db),
):
    group = _get_group_or_404(group_id, db)
    if group.status == models.GroupStatus.archived:
        raise HTTPException(status_code=400, detail="Archived groups cannot be changed")
    member = db.query(models.GroupMember).filter(
        models.GroupMember.group_id == group.id,
        models.GroupMember.student_id == student_id).first()
    if not member:
        raise HTTPException(status_code=404, detail="Student is not in this group")
    db.delete(member)
    db.commit()
    db.refresh(group)
    log_event(user.id, "group_member_remove", "group", group.id, {"student_id": student_id})
    return group


@router.put("/{group_id}/mentor", response_model=schemas.GroupOut)
def set_group_mentor(
    group_id: int,
    payload: schemas.GroupMentorUpdate,
    user: models.User = Depends(require_role(*MANAGERS)),
    db: Session = Depends(get_db),
):
    group = _get_group_or_404(group_id, db)
    if not db.query(models.TeacherProfile).filter(models.TeacherProfile.id == payload.mentor_id).first():
        raise HTTPException(status_code=404, detail="Mentor not found")
    group.mentor_id = payload.mentor_id
    db.commit()
    db.refresh(group)
    log_event(user.id, "group_mentor_set", "group", group.id, {"mentor_id": payload.mentor_id})
    return group


@router.put("/{group_id}/leader", response_model=schemas.GroupOut)
def set_group_leader(
    group_id: int,
    payload: schemas.GroupLeaderUpdate,
    user: models.User = Depends(require_role(*MANAGERS)),
    db: Session = Depends(get_db),
):
    """The coordinator assigns (or reassigns) the group leader. Group
    creation already makes the first member the leader; this endpoint
    covers reassignment, which the group-based proposal workflow depends
    on (only the leader can submit)."""
    group = _get_group_or_404(group_id, db)
    target = next((m for m in group.members if m.student_id == payload.student_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="That student is not a member of this group")
    for m in group.members:
        m.is_leader = (m.student_id == payload.student_id)
    db.commit()
    db.refresh(group)
    log_event(user.id, "group_leader_set", "group", group.id, {"student_id": payload.student_id})
    return group


@router.put("/{group_id}/exception", response_model=schemas.GroupOut)
def set_group_exception(
    group_id: int,
    payload: schemas.GroupExceptionApproval,
    user: models.User = Depends(require_role(*MANAGERS)),
    db: Session = Depends(get_db),
):
    group = _get_group_or_404(group_id, db)
    group.exception_approved = payload.approved
    group.exception_reason = payload.reason
    db.commit()
    db.refresh(group)
    log_event(user.id, "group_exception", "group", group.id, {"approved": payload.approved})
    return group


@router.post("/{group_id}/publish", response_model=schemas.GroupOut)
def publish_group(
    group_id: int,
    user: models.User = Depends(require_role(*MANAGERS)),
    db: Session = Depends(get_db),
):
    group = _get_group_or_404(group_id, db)
    if group.status == models.GroupStatus.active:
        return group
    if group.status == models.GroupStatus.archived:
        raise HTTPException(status_code=400, detail="Archived groups cannot be published")
    if not group.members:
        raise HTTPException(status_code=400, detail="Cannot publish an empty group")
    if len(group.members) < 4 and not group.exception_approved:
        raise HTTPException(
            status_code=400,
            detail="Incomplete groups require coordinator exception approval before publishing",
        )
    group.status = models.GroupStatus.active
    db.commit()
    db.refresh(group)
    member_user_ids = []
    for m in group.members:
        profile = db.query(models.StudentProfile).filter(models.StudentProfile.id == m.student_id).first()
        if profile:
            member_user_ids.append(profile.user_id)
    notify_users(db, member_user_ids, f"Group '{group.name}' is now active",
                 "Your group has been published by the coordinator.", kind="group")
    log_event(user.id, "group_publish", "group", group.id, {})
    return group


@router.delete("/{group_id}", response_model=schemas.GroupOut)
def archive_group(
    group_id: int,
    user: models.User = Depends(require_role(models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    group = _get_group_or_404(group_id, db)
    group.status = models.GroupStatus.archived
    db.commit()
    db.refresh(group)
    log_event(user.id, "group_archive", "group", group.id, {})
    return group
