from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..core.database import get_db
from ..core.deps import get_current_user, require_role
from ..services.audit import log_event

router = APIRouter(prefix="/announcements", tags=["announcements"])

# Broadcasting is the coordinator's job, not the admin's. The admin's role
# is choosing the coordinator; only the (single) coordinator publishes.
VIEWERS = (models.UserRole.admin, models.UserRole.coordinator, models.UserRole.teacher)
MANAGERS = (models.UserRole.coordinator,)
_VALID_AUDIENCES = {"all", "year", "batch", "group"}


def _visible_to_student(ann: models.Announcement, student: models.StudentProfile, db: Session) -> bool:
    if ann.audience == "all":
        return True
    if ann.audience == "year":
        return bool(student.year and student.year == ann.audience_value)
    if ann.audience == "batch":
        return bool(student.batch and student.batch == ann.audience_value)
    if ann.audience == "group":
        try:
            group_id = int(ann.audience_value)
        except (TypeError, ValueError):
            return False
        return db.query(models.GroupMember).filter(
            models.GroupMember.group_id == group_id,
            models.GroupMember.student_id == student.id).first() is not None
    return False


@router.get("", response_model=List[schemas.AnnouncementOut])
def list_announcements(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(models.Announcement)
        .filter(models.Announcement.is_active == True)  # noqa: E712
        .order_by(models.Announcement.created_at.desc())
        .all()
    )
    if user.role in VIEWERS:
        return rows
    student = db.query(models.StudentProfile).filter(models.StudentProfile.user_id == user.id).first()
    if not student:
        return [a for a in rows if a.audience == "all"]
    return [a for a in rows if _visible_to_student(a, student, db)]


@router.post("", response_model=schemas.AnnouncementOut, status_code=201)
def create_announcement(
    payload: schemas.AnnouncementCreate,
    user: models.User = Depends(require_role(*MANAGERS)),
    db: Session = Depends(get_db),
):
    if payload.audience not in _VALID_AUDIENCES:
        raise HTTPException(status_code=400, detail=f"Audience must be one of {sorted(_VALID_AUDIENCES)}")
    if payload.audience != "all" and not payload.audience_value:
        raise HTTPException(status_code=400, detail="audience_value is required for scoped audiences")
    ann = models.Announcement(
        title=payload.title, body=payload.body, audience=payload.audience,
        audience_value=payload.audience_value, created_by_id=user.id,
    )
    db.add(ann)
    db.commit()
    db.refresh(ann)
    log_event(user.id, "announcement_create", "announcement", ann.id, {"audience": ann.audience})
    return ann


@router.put("/{announcement_id}", response_model=schemas.AnnouncementOut)
def update_announcement(
    announcement_id: int,
    payload: schemas.AnnouncementCreate,
    user: models.User = Depends(require_role(*MANAGERS)),
    db: Session = Depends(get_db),
):
    ann = db.query(models.Announcement).filter(models.Announcement.id == announcement_id).first()
    if not ann:
        raise HTTPException(status_code=404, detail="Announcement not found")
    # No own-only check: there is exactly one coordinator, and a replaced
    # coordinator's successor must still be able to manage past notices.
    ann.title, ann.body, ann.audience, ann.audience_value = (
        payload.title, payload.body, payload.audience, payload.audience_value)
    db.commit()
    db.refresh(ann)
    log_event(user.id, "announcement_update", "announcement", ann.id, {})
    return ann


@router.delete("/{announcement_id}")
def deactivate_announcement(
    announcement_id: int,
    user: models.User = Depends(require_role(*MANAGERS)),
    db: Session = Depends(get_db),
):
    ann = db.query(models.Announcement).filter(models.Announcement.id == announcement_id).first()
    if not ann:
        raise HTTPException(status_code=404, detail="Announcement not found")
    ann.is_active = False
    db.commit()
    log_event(user.id, "announcement_deactivate", "announcement", ann.id, {})
    return {"detail": "Announcement deactivated"}
