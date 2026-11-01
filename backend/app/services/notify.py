"""Server-side notifications only — never from frontend-supplied data."""
from .. import models
from ..core.database import SessionLocal


def notify_users(db, user_ids, title, body, kind="general", project_id=None):
    ids = [uid for uid in dict.fromkeys(user_ids) if uid]
    if not ids:
        return
    for uid in ids:
        db.add(models.Notification(
            user_id=uid, title=title, body=body, kind=kind,
            related_project_id=project_id,
        ))
    db.commit()


def notify_project_members(db, project, title, body, kind="project"):
    user_ids = []
    for m in project.members:
        profile = db.query(models.StudentProfile).filter(
            models.StudentProfile.id == m.student_id
        ).first()
        if profile:
            user_ids.append(profile.user_id)
    notify_users(db, user_ids, title, body, kind=kind, project_id=project.id)
