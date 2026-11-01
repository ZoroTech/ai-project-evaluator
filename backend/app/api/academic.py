"""Academic structure, derived from real roster + group data.

There is deliberately no separate hand-maintained 'structure' table that
could drift from the roster: years, branches, divisions and batches are
aggregated from roster entries, and groups are counted per batch."""
from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from .. import models
from ..core.database import get_db
from ..core.deps import require_role

router = APIRouter(prefix="/academic", tags=["academic"])

VIEWERS = (models.UserRole.admin, models.UserRole.coordinator, models.UserRole.teacher)


@router.get("/overview")
def academic_overview(
    user: models.User = Depends(require_role(*VIEWERS)),
    db: Session = Depends(get_db),
):
    roster_rows = db.query(
        models.RosterEntry.year, models.RosterEntry.branch,
        models.RosterEntry.division, models.RosterEntry.batch,
        func.count(models.RosterEntry.id),
    ).group_by(
        models.RosterEntry.year, models.RosterEntry.branch,
        models.RosterEntry.division, models.RosterEntry.batch,
    ).all()
    batches = [{
        "year": r[0], "branch": r[1], "division": r[2], "batch": r[3], "roster_count": r[4],
    } for r in roster_rows]

    group_rows = db.query(
        models.Group.batch, models.Group.status, func.count(models.Group.id),
    ).group_by(models.Group.batch, models.Group.status).all()
    groups_by_batch = {}
    for batch, status, count in group_rows:
        groups_by_batch.setdefault(batch, {})[status.value] = count

    return {
        "batches": batches,
        "groups_by_batch": groups_by_batch,
        "total_roster": sum(r[4] for r in roster_rows),
        "total_groups": db.query(func.count(models.Group.id)).scalar(),
    }
