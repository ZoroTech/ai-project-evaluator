from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from .. import models, schemas
from ..core.config import (
    ADMIN_EMAILS, COORDINATOR_EMAILS, FRONTEND_ORIGINS, INSTITUTIONAL_EMAIL_DOMAIN,
    MAX_TEAM_SIZE, SUPABASE_BUCKET, AI_PROVIDER, EMBEDDING_DIM,
)
from ..core.database import get_db
from ..core.deps import require_role
from ..core.security import hash_password
from ..services import ai as ai_service
from ..services import email as email_service
from ..services import embeddings
from ..services import storage
from ..services.audit import log_event

router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/users", response_model=List[schemas.UserOut])
def list_users(
    role: Optional[str] = None,
    search: Optional[str] = None,
    user: models.User = Depends(require_role(models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    q = db.query(models.User)
    if role:
        q = q.filter(models.User.role == role)
    if search:
        like = f"%{search.lower()}%"
        q = q.filter(models.User.full_name.ilike(like) | models.User.email.ilike(like))
    return q.order_by(models.User.created_at.desc()).all()


@router.post("/users", response_model=schemas.UserOut, status_code=201)
def create_user(
    payload: schemas.AdminUserCreate,
    user: models.User = Depends(require_role(models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    """Admin provisions any role account directly. Coordinator accounts
    created here are the only way to create a coordinator besides the
    COORDINATOR_EMAILS allowlist — self-registration can never mint one.
    There is exactly one coordinator: creating a second one is refused;
    use PUT /admin/coordinator to replace the current one."""
    email = payload.email.lower()
    if payload.role == models.UserRole.coordinator:
        existing = db.query(models.User).filter(
            models.User.role == models.UserRole.coordinator,
            models.User.is_active == True).first()  # noqa: E712
        if existing:
            raise HTTPException(
                status_code=400,
                detail="There is already an active coordinator. Use Replace coordinator to appoint a different person.")
    if db.query(models.User).filter(models.User.email == email).first():
        raise HTTPException(status_code=400, detail="An account with this email already exists")
    if email not in ADMIN_EMAILS and email not in COORDINATOR_EMAILS \
            and not email.endswith(INSTITUTIONAL_EMAIL_DOMAIN):
        raise HTTPException(status_code=400, detail="Email must use the institutional domain")
    new_user = models.User(
        email=email, hashed_password=hash_password(payload.password),
        full_name=payload.full_name, role=payload.role, auth_provider="password")
    db.add(new_user)
    db.flush()
    if payload.role == models.UserRole.student:
        db.add(models.StudentProfile(
            user_id=new_user.id, roll_number=payload.roll_number, branch=payload.branch,
            year=payload.year, division=payload.division, batch=payload.batch,
            skills=[], interests=[]))
    elif payload.role == models.UserRole.teacher:
        db.add(models.TeacherProfile(user_id=new_user.id, department=payload.department))
    db.commit()
    db.refresh(new_user)
    log_event(user.id, "admin_user_create", "user", new_user.id, {"role": payload.role.value})
    return new_user


@router.put("/students/{student_id}", response_model=schemas.StudentProfileOut)
def update_student_profile(
    student_id: int,
    payload: schemas.AdminStudentProfileUpdate,
    user: models.User = Depends(require_role(models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    """Administrative profile update — the ONLY route that may change a
    student's registered academic year. Students cannot change their own
    year via PUT /students/me; that route silently ignores the field."""
    profile = db.query(models.StudentProfile).filter(models.StudentProfile.id == student_id).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Student profile not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(profile, field, value)
    db.commit()
    db.refresh(profile)
    return profile


@router.put("/coordinator", response_model=schemas.UserOut)
def replace_coordinator(
    payload: schemas.CoordinatorReplace,
    user: models.User = Depends(require_role(models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    """The single-coordinator rule, with replacement. The previous
    coordinator (if any) is demoted to teacher so their account keeps
    working; the new coordinator is either an existing user or a freshly
    created account. Only one active coordinator can exist afterwards."""
    if payload.user_id is not None:
        target = db.query(models.User).filter(models.User.id == payload.user_id).first()
        if not target:
            raise HTTPException(status_code=404, detail="User not found")
        if target.role == models.UserRole.admin:
            raise HTTPException(status_code=400, detail="An admin account cannot also be the coordinator")
        if not target.is_active:
            raise HTTPException(status_code=400, detail="A deactivated account cannot become coordinator")
    else:
        if not payload.email or not payload.full_name or not payload.password:
            raise HTTPException(
                status_code=400,
                detail="Provide user_id of an existing user, or email + full_name + password for a new coordinator")
        email = payload.email.lower()
        if db.query(models.User).filter(models.User.email == email).first():
            raise HTTPException(status_code=400, detail="An account with this email already exists")
        if email not in ADMIN_EMAILS and email not in COORDINATOR_EMAILS \
                and not email.endswith(INSTITUTIONAL_EMAIL_DOMAIN):
            raise HTTPException(status_code=400, detail="Email must use the institutional domain")
        target = models.User(
            email=email, hashed_password=hash_password(payload.password),
            full_name=payload.full_name, role=models.UserRole.coordinator, auth_provider="password")
        db.add(target)
        db.flush()

    previous = db.query(models.User).filter(
        models.User.role == models.UserRole.coordinator,
        models.User.id != target.id).all()
    for old in previous:
        old.role = models.UserRole.teacher
        if not db.query(models.TeacherProfile).filter(
                models.TeacherProfile.user_id == old.id).first():
            db.add(models.TeacherProfile(user_id=old.id, department="Computer Engineering"))
    target.role = models.UserRole.coordinator
    db.commit()
    db.refresh(target)
    log_event(user.id, "admin_coordinator_replace", "user", target.id,
              {"previous_coordinator_ids": [o.id for o in previous]})
    return target


@router.put("/users/{user_id}/active")
def set_user_active(
    user_id: int,
    active: bool,
    user: models.User = Depends(require_role(models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    target = db.query(models.User).filter(models.User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if target.id == user.id and not active:
        raise HTTPException(status_code=400, detail="You cannot deactivate your own admin account")
    target.is_active = active
    db.commit()
    log_event(user.id, "admin_user_active", "user", target.id, {"active": active})
    return {"detail": f"Account {'activated' if active else 'deactivated'}"}


@router.get("/analytics")
def analytics(
    user: models.User = Depends(require_role(models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    """Real aggregates only — every number comes from the database."""
    projects_by_status = dict(
        db.query(models.Project.status, func.count(models.Project.id))
        .group_by(models.Project.status).all())
    projects_by_domain = dict(
        db.query(models.Project.domain, func.count(models.Project.id))
        .group_by(models.Project.domain).all())
    total_users = db.query(func.count(models.User.id)).scalar()
    total_students = db.query(func.count(models.User.id)).filter(
        models.User.role == models.UserRole.student).scalar()
    total_teachers = db.query(func.count(models.User.id)).filter(
        models.User.role == models.UserRole.teacher).scalar()
    total_groups = db.query(func.count(models.Group.id)).scalar()
    active_groups = db.query(func.count(models.Group.id)).filter(
        models.Group.status == models.GroupStatus.active).scalar()
    total_uploads = db.query(func.count(models.ProjectUpload.id)).scalar()
    scored = db.query(models.Evaluation).filter(
        models.Evaluation.teacher_score.isnot(None)).all()
    avg_score_pct = None
    if scored:
        avg_score_pct = round(
            100 * sum(e.teacher_score for e in scored) / sum(e.max_marks for e in scored), 1)
    historical = db.query(func.count(models.Project.id)).filter(
        models.Project.is_historical == True).scalar()  # noqa: E712
    return {
        "users": {"total": total_users, "students": total_students, "teachers": total_teachers},
        "projects": {
            "total": sum(projects_by_status.values()),
            "by_status": {k.value: v for k, v in projects_by_status.items()},
            "by_domain": projects_by_domain,
            "historical": historical,
        },
        "groups": {"total": total_groups, "active": active_groups},
        "uploads": {"total": total_uploads},
        "evaluations": {"scored_criteria": len(scored), "average_score_percent": avg_score_pct},
    }


@router.get("/settings")
def settings(user: models.User = Depends(require_role(models.UserRole.admin))):
    """Non-secret operational settings only. Secrets are never returned."""
    return {
        "institutional_email_domain": INSTITUTIONAL_EMAIL_DOMAIN,
        "admin_emails_count": len(ADMIN_EMAILS),
        "coordinator_emails_count": len(COORDINATOR_EMAILS),
        "max_team_size": MAX_TEAM_SIZE,
        "frontend_origins": FRONTEND_ORIGINS,
        "storage": {"bucket": SUPABASE_BUCKET, "configured": storage.storage_configured()},
        "ai": {"provider": AI_PROVIDER, "llm_configured": ai_service.is_configured(),
               "embeddings_configured": embeddings.provider_configured(),
               "embedding_dim": EMBEDDING_DIM},
        "email": {"smtp_configured": email_service.is_configured()},
    }
