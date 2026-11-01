from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from .. import models, schemas
from ..core.database import get_db
from ..core.deps import get_current_user

router = APIRouter(prefix="/notifications", tags=["notifications"])


@router.get("/mine", response_model=List[schemas.NotificationOut])
def my_notifications(
    limit: int = 50,
    unread_only: bool = Query(default=False),
    kind: Optional[str] = Query(default=None),
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """The mentor Notifications page filters by unread and by kind
    (review / milestone / upload / group / project / general). No
    deadline or pending-evaluation notifications are fabricated: nothing
    emits those kinds, so the page surfaces pending evaluations and
    upcoming deadlines from real milestone/evaluation data instead."""
    query = db.query(models.Notification).filter(models.Notification.user_id == user.id)
    if unread_only:
        query = query.filter(models.Notification.is_read == False)  # noqa: E712
    if kind:
        query = query.filter(models.Notification.kind == kind)
    return (
        query
        .order_by(models.Notification.created_at.desc())
        .limit(min(limit, 200))
        .all()
    )


@router.put("/read-all", response_model=dict)
def mark_all_notifications_read(
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Mark every unread notification of the caller as read. Ownership is
    enforced by the user_id filter — one user can never clear another's."""
    updated = (
        db.query(models.Notification)
        .filter(models.Notification.user_id == user.id,
                models.Notification.is_read == False)  # noqa: E712
        .update({"is_read": True}, synchronize_session=False)
    )
    db.commit()
    return {"updated": updated}


@router.put("/{notification_id}/read", response_model=schemas.NotificationOut)
def mark_notification_read(
    notification_id: int,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    note = db.query(models.Notification).filter(
        models.Notification.id == notification_id,
        models.Notification.user_id == user.id).first()
    if not note:
        raise HTTPException(status_code=404, detail="Notification not found")
    note.is_read = True
    db.commit()
    db.refresh(note)
    return note
