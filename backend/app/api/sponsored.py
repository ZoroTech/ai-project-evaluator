from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..core.database import get_db
from ..core.deps import get_current_user, require_role
from ..services.audit import log_event

router = APIRouter(prefix="/sponsored", tags=["sponsored"])

_VALID_TRANSITIONS = {
    models.SponsoredStatus.draft: {models.SponsoredStatus.published, models.SponsoredStatus.archived},
    models.SponsoredStatus.published: {models.SponsoredStatus.closed, models.SponsoredStatus.archived},
    models.SponsoredStatus.closed: {models.SponsoredStatus.archived},
    models.SponsoredStatus.archived: set(),
}


def _get_or_404(sponsored_id: int, db: Session) -> models.SponsoredProject:
    row = db.query(models.SponsoredProject).filter(models.SponsoredProject.id == sponsored_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Sponsored project not found")
    return row


@router.get("", response_model=List[schemas.SponsoredOut])
def list_sponsored(
    status: Optional[str] = None,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(models.SponsoredProject)
    if user.role == models.UserRole.student:
        q = q.filter(models.SponsoredProject.status == models.SponsoredStatus.published)
    elif status:
        q = q.filter(models.SponsoredProject.status == status)
    return q.order_by(models.SponsoredProject.created_at.desc()).all()


@router.get("/{sponsored_id}", response_model=schemas.SponsoredOut)
def get_sponsored(sponsored_id: int, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = _get_or_404(sponsored_id, db)
    if user.role == models.UserRole.student and row.status != models.SponsoredStatus.published:
        raise HTTPException(status_code=404, detail="Sponsored project not found")
    return row


@router.get("/{sponsored_id}/admin", response_model=schemas.SponsoredAdminOut)
def get_sponsored_admin(
    sponsored_id: int,
    user: models.User = Depends(require_role(models.UserRole.admin, models.UserRole.coordinator)),
    db: Session = Depends(get_db),
):
    """Admin/coordinator view, including contact info (never in student responses)."""
    return _get_or_404(sponsored_id, db)


@router.post("", response_model=schemas.SponsoredOut, status_code=201)
def create_sponsored(
    payload: schemas.SponsoredCreate,
    user: models.User = Depends(require_role(models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    row = models.SponsoredProject(
        title=payload.title, description=payload.description, domain=payload.domain,
        sponsor_name=payload.sponsor_name, seats=payload.seats,
        status=models.SponsoredStatus.draft, created_by_id=user.id,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    log_event(user.id, "sponsored_create", "sponsored", row.id, {})
    return row


@router.put("/{sponsored_id}", response_model=schemas.SponsoredOut)
def update_sponsored(
    sponsored_id: int,
    payload: schemas.SponsoredCreate,
    user: models.User = Depends(require_role(models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    row = _get_or_404(sponsored_id, db)
    if row.status != models.SponsoredStatus.draft:
        raise HTTPException(status_code=400, detail="Only drafts can be edited")
    row.title, row.description, row.domain = payload.title, payload.description, payload.domain
    row.sponsor_name, row.seats = payload.sponsor_name, payload.seats
    db.commit()
    db.refresh(row)
    log_event(user.id, "sponsored_update", "sponsored", row.id, {})
    return row


@router.put("/{sponsored_id}/status", response_model=schemas.SponsoredOut)
def set_sponsored_status(
    sponsored_id: int,
    payload: schemas.SponsoredStatusUpdate,
    user: models.User = Depends(require_role(models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    row = _get_or_404(sponsored_id, db)
    if payload.status not in _VALID_TRANSITIONS[row.status]:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot move a {row.status.value} opportunity to {payload.status.value}",
        )
    row.status = payload.status
    db.commit()
    db.refresh(row)
    log_event(user.id, "sponsored_status", "sponsored", row.id, {"status": payload.status.value})
    return row


@router.post("/{sponsored_id}/apply", response_model=schemas.SponsoredApplicationOut, status_code=201)
def apply_sponsored(
    sponsored_id: int,
    payload: schemas.SponsoredApplicationCreate,
    user: models.User = Depends(require_role(models.UserRole.student)),
    db: Session = Depends(get_db),
):
    row = _get_or_404(sponsored_id, db)
    if row.status != models.SponsoredStatus.published:
        raise HTTPException(status_code=400, detail="This opportunity is not open for applications")
    student = db.query(models.StudentProfile).filter(models.StudentProfile.user_id == user.id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student profile not found")
    if db.query(models.SponsoredApplication).filter(
            models.SponsoredApplication.sponsored_id == row.id,
            models.SponsoredApplication.student_id == student.id).first():
        raise HTTPException(status_code=400, detail="You have already applied to this opportunity")
    if row.seats is not None:
        count = db.query(models.SponsoredApplication).filter(
            models.SponsoredApplication.sponsored_id == row.id).count()
        if count >= row.seats:
            raise HTTPException(status_code=400, detail="All seats for this opportunity are filled")
    app = models.SponsoredApplication(sponsored_id=row.id, student_id=student.id, message=payload.message)
    db.add(app)
    db.commit()
    db.refresh(app)
    log_event(user.id, "sponsored_apply", "sponsored", row.id, {"student_id": student.id})
    return app


@router.get("/{sponsored_id}/applications", response_model=List[schemas.SponsoredApplicationOut])
def list_applications(
    sponsored_id: int,
    user: models.User = Depends(require_role(models.UserRole.admin, models.UserRole.coordinator)),
    db: Session = Depends(get_db),
):
    _get_or_404(sponsored_id, db)
    return (
        db.query(models.SponsoredApplication)
        .filter(models.SponsoredApplication.sponsored_id == sponsored_id)
        .order_by(models.SponsoredApplication.created_at.desc())
        .all()
    )
