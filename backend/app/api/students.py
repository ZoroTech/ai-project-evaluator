from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..core.database import get_db
from ..core.deps import get_current_user, require_role

router = APIRouter(prefix="/students", tags=["students"])


def _own_profile(user: models.User, db: Session) -> models.StudentProfile:
    profile = db.query(models.StudentProfile).filter(models.StudentProfile.user_id == user.id).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Student profile not found")
    return profile


@router.get("/me", response_model=schemas.StudentProfileOut)
def get_my_profile(user: models.User = Depends(require_role(models.UserRole.student)), db: Session = Depends(get_db)):
    return _own_profile(user, db)


@router.put("/me", response_model=schemas.StudentProfileOut)
def update_my_profile(
    payload: schemas.StudentProfileUpdate,
    user: models.User = Depends(require_role(models.UserRole.student)),
    db: Session = Depends(get_db),
):
    profile = _own_profile(user, db)
    data = payload.model_dump(exclude_unset=True)
    # Year lock: a student may not change their own registered academic
    # year, even if the client sends it. Only the admin route may.
    data.pop("year", None)
    for field, value in data.items():
        setattr(profile, field, value)
    db.commit()
    db.refresh(profile)
    return profile


@router.get("", response_model=List[schemas.StudentProfileOut])
def list_students(
    year: Optional[str] = None,
    branch: Optional[str] = None,
    division: Optional[str] = None,
    batch: Optional[str] = None,
    search: Optional[str] = None,
    user: models.User = Depends(require_role(
        models.UserRole.teacher, models.UserRole.admin, models.UserRole.coordinator)),
    db: Session = Depends(get_db),
):
    q = db.query(models.StudentProfile).join(models.User)
    if year:
        q = q.filter(models.StudentProfile.year == year)
    if branch:
        q = q.filter(models.StudentProfile.branch == branch)
    if division:
        q = q.filter(models.StudentProfile.division == division)
    if batch:
        q = q.filter(models.StudentProfile.batch == batch)
    if search:
        like = f"%{search.lower()}%"
        q = q.filter(
            models.User.full_name.ilike(like) | models.User.email.ilike(like)
            | models.StudentProfile.roll_number.ilike(like)
        )
    return q.order_by(models.User.full_name).all()


@router.get("/ungrouped", response_model=List[schemas.StudentProfileOut])
def ungrouped_students(
    user: models.User = Depends(require_role(
        models.UserRole.teacher, models.UserRole.admin, models.UserRole.coordinator)),
    db: Session = Depends(get_db),
):
    """Students who are not on any project team yet."""
    grouped_ids = {row[0] for row in db.query(models.ProjectMember.student_id).all()}
    return (
        db.query(models.StudentProfile)
        .filter(~models.StudentProfile.id.in_(grouped_ids) if grouped_ids else True)
        .order_by(models.StudentProfile.id)
        .all()
    )
