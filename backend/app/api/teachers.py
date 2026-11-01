from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..core.database import get_db
from ..core.deps import get_current_user, require_role
from ..core.security import hash_password
from ..services.audit import log_event

router = APIRouter(prefix="/teachers", tags=["teachers"])


@router.get("", response_model=List[schemas.TeacherOut])
def list_teachers(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.query(models.TeacherProfile).join(models.User).order_by(models.User.full_name).all()


@router.post("", response_model=schemas.TeacherOut, status_code=201)
def create_teacher(
    payload: schemas.AdminUserCreate,
    user: models.User = Depends(require_role(models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    """Admin provisions a faculty account directly (used by Faculty
    management). Email must be institutional unless allowlisted."""
    from ..core.config import ADMIN_EMAILS, COORDINATOR_EMAILS, INSTITUTIONAL_EMAIL_DOMAIN
    email = payload.email.lower()
    if db.query(models.User).filter(models.User.email == email).first():
        raise HTTPException(status_code=400, detail="An account with this email already exists")
    if email not in ADMIN_EMAILS and email not in COORDINATOR_EMAILS \
            and not email.endswith(INSTITUTIONAL_EMAIL_DOMAIN):
        raise HTTPException(status_code=400, detail="Email must use the institutional domain")
    new_user = models.User(email=email, hashed_password=hash_password(payload.password),
                           full_name=payload.full_name, role=models.UserRole.teacher,
                           auth_provider="password")
    db.add(new_user)
    db.flush()
    # Single-department project: every faculty member is Computer
    # Engineering. The frontend no longer asks for a department at all.
    profile = models.TeacherProfile(user_id=new_user.id, department="Computer Engineering")
    db.add(profile)
    db.commit()
    db.refresh(profile)
    log_event(user.id, "teacher_create", "user", new_user.id, {})
    return profile


@router.put("/{teacher_id}", response_model=schemas.TeacherOut)
def update_teacher(
    teacher_id: int,
    payload: schemas.TeacherUpdate,
    user: models.User = Depends(require_role(models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    profile = db.query(models.TeacherProfile).filter(models.TeacherProfile.id == teacher_id).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Teacher not found")
    # Single-department project: department is fixed, not editable.
    profile.department = "Computer Engineering"
    db.commit()
    db.refresh(profile)
    return profile
