"""Best-effort audit logging with its own session, called AFTER the
caller's commit, so an audit failure can never fail the request it logs.
"""
from .. import models
from ..core.database import SessionLocal


def log_event(user_id, action, entity_type=None, entity_id=None, details=None):
    try:
        db = SessionLocal()
        try:
            db.add(models.AuditLog(
                user_id=user_id, action=action,
                entity_type=entity_type, entity_id=entity_id, details=details,
            ))
            db.commit()
        finally:
            db.close()
    except Exception as e:
        print(f"[audit] failed to log {action}: {e}")
