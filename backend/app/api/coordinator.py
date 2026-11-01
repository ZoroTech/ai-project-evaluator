from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from .. import models
from ..core.database import get_db
from ..core.deps import require_role

router = APIRouter(prefix="/coordinator", tags=["coordinator"])

VIEWERS = (models.UserRole.coordinator, models.UserRole.admin)


@router.get("/reports")
def reports(user: models.User = Depends(require_role(*VIEWERS)), db: Session = Depends(get_db)):
    """One row per group: members, mentor, linked project statuses, and
    milestone completion. Exportable from the frontend as CSV of real rows."""
    rows = []
    groups = db.query(models.Group).order_by(models.Group.created_at.desc()).all()
    for group in groups:
        member_ids = [m.student_id for m in group.members]
        projects = []
        if member_ids:
            projects = db.query(models.Project).join(models.ProjectMember).filter(
                models.ProjectMember.student_id.in_(member_ids)).distinct().all()
        total_milestones = completed = 0
        for p in projects:
            milestones = db.query(models.Milestone).filter(models.Milestone.project_id == p.id).all()
            total_milestones += len(milestones)
            completed += sum(1 for m in milestones if m.status == models.MilestoneStatus.completed)
        mentor_name = None
        if group.mentor_id:
            mentor = db.query(models.TeacherProfile).filter(
                models.TeacherProfile.id == group.mentor_id).first()
            mentor_name = mentor.user.full_name if mentor and mentor.user else None
        rows.append({
            "group_id": group.id,
            "group_name": group.name,
            "batch": group.batch,
            "division": group.division,
            "status": group.status.value,
            "member_count": len(member_ids),
            "mentor_name": mentor_name,
            "projects": [{"id": p.id, "title": p.title, "status": p.status.value} for p in projects],
            "milestone_progress_percent": round(100 * completed / total_milestones, 1) if total_milestones else 0,
            "milestones_completed": completed,
            "milestones_total": total_milestones,
        })
    return rows


@router.get("/workload")
def workload(user: models.User = Depends(require_role(*VIEWERS)), db: Session = Depends(get_db)):
    """One row per mentor: groups supervised, students, pending reviews,
    and average milestone progress of their projects."""
    rows = []
    teachers = db.query(models.TeacherProfile).join(models.User).order_by(models.User.full_name).all()
    for teacher in teachers:
        groups = db.query(models.Group).filter(models.Group.mentor_id == teacher.id).all()
        member_count = sum(len(g.members) for g in groups)
        pending = db.query(models.Project).filter(
            models.Project.teacher_id == teacher.id,
            models.Project.status == models.ProjectStatus.pending).count()
        approved = db.query(models.Project).filter(
            models.Project.teacher_id == teacher.id,
            models.Project.status == models.ProjectStatus.approved).all()
        total_milestones = completed = 0
        for p in approved:
            milestones = db.query(models.Milestone).filter(models.Milestone.project_id == p.id).all()
            total_milestones += len(milestones)
            completed += sum(1 for m in milestones if m.status == models.MilestoneStatus.completed)
        rows.append({
            "teacher_id": teacher.id,
            "name": teacher.user.full_name if teacher.user else None,
            "department": teacher.department,
            "group_count": len(groups),
            "student_count": member_count,
            "pending_reviews": pending,
            "approved_projects": len(approved),
            "milestone_progress_percent": round(100 * completed / total_milestones, 1) if total_milestones else 0,
        })
    return rows
