import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..core.database import get_db
from ..core.deps import require_role
from ..services.audit import log_event
from .projects import _can_access_project

router = APIRouter(prefix="/projects/{project_id}/evaluations", tags=["evaluations"])

# Mentor final evaluations live under /projects (not under /evaluations):
# GET /projects/final-evaluations (mentor's own list) and
# GET|PUT /projects/{project_id}/final-evaluation (one project's evaluation).
final_router = APIRouter(prefix="/projects", tags=["final-evaluations"])


def _final_eval_out(ev: models.FinalEvaluation) -> schemas.FinalEvaluationOut:
    scores = [schemas.FinalEvaluationScoreOut(criterion=s.criterion, score=s.score) for s in ev.scores]
    total = sum(s.score for s in ev.scores if s.score is not None)
    total_max = models.FINAL_EVALUATION_TOTAL
    return schemas.FinalEvaluationOut(
        id=ev.id, project_id=ev.project_id, teacher_id=ev.teacher_id, status=ev.status,
        overall_remarks=ev.overall_remarks, submitted_at=ev.submitted_at,
        created_at=ev.created_at, updated_at=ev.updated_at, scores=scores,
        total=total, percent=round(100 * total / total_max, 1) if total_max else 0,
        total_max=total_max)


def _teacher_profile_or_none(user: models.User, db: Session) -> Optional[models.TeacherProfile]:
    if user.role != models.UserRole.teacher:
        return None
    return db.query(models.TeacherProfile).filter(models.TeacherProfile.user_id == user.id).first()


def _require_assigned_mentor(user: models.User, project: models.Project, db: Session) -> None:
    """Only the project's assigned mentor may write its final evaluation
    (admins keep their override, as elsewhere). This closes the gap where
    any teacher could score any project's evaluations."""
    if user.role == models.UserRole.admin:
        return
    teacher = _teacher_profile_or_none(user, db)
    if not teacher or teacher.id != project.teacher_id:
        raise HTTPException(status_code=403, detail="Only the assigned mentor can evaluate this project")


def _heuristic_ai_score(criterion: str, project: models.Project, db: Session):
    """Scores only what's verifiable: milestone progress, and (for
    Documentation) whether real documentation files were uploaded. Criteria
    that can't be measured heuristically return None — never a fabricated
    number."""
    max_marks = next((c["max_marks"] for c in models.DEFAULT_RUBRIC if c["criterion"] == criterion), 10)
    milestones = db.query(models.Milestone).filter(models.Milestone.project_id == project.id).all()
    progress_ratio = 0.0
    if milestones:
        completed = sum(1 for m in milestones if m.status == models.MilestoneStatus.completed)
        progress_ratio = completed / len(milestones)

    if criterion == "Documentation":
        latest_upload = db.query(models.ProjectUpload).filter(
            models.ProjectUpload.project_id == project.id).order_by(
            models.ProjectUpload.version_number.desc()).first()
        if not latest_upload:
            return 0.0
        doc_markers = ("readme", "docs/", ".md", "documentation")
        filenames = [f["name"].lower() for f in (latest_upload.file_manifest or [])]
        has_docs = any(marker in name for name in filenames for marker in doc_markers)
        ratio = 0.7 if has_docs else 0.15
    elif criterion in ("Testing", "Code Quality", "Functionality"):
        ratio = progress_ratio
    else:
        return None
    return round(max_marks * ratio, 1)


@router.get("", response_model=List[schemas.EvaluationOut])
def list_evaluations(
    project_id: int,
    user: models.User = Depends(require_role(models.UserRole.teacher, models.UserRole.admin, models.UserRole.student)),
    db: Session = Depends(get_db),
):
    project = db.query(models.Project).filter(models.Project.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    if not _can_access_project(user, project, db):
        raise HTTPException(status_code=403, detail="You cannot view evaluations for this project")
    evaluations = db.query(models.Evaluation).filter(models.Evaluation.project_id == project_id).all()
    for ev in evaluations:
        if ev.teacher_score is None:
            suggested = _heuristic_ai_score(ev.criterion, project, db)
            if suggested is not None:
                ev.ai_suggested_score = suggested
    db.commit()
    return evaluations


@router.put("/{evaluation_id}", response_model=schemas.EvaluationOut)
def score_evaluation(
    project_id: int,
    evaluation_id: int,
    payload: schemas.EvaluationScoreUpdate,
    user: models.User = Depends(require_role(models.UserRole.teacher, models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    evaluation = db.query(models.Evaluation).filter(
        models.Evaluation.id == evaluation_id,
        models.Evaluation.project_id == project_id).first()
    if not evaluation:
        raise HTTPException(status_code=404, detail="Evaluation criterion not found")
    # Ownership gap fixed (mentor redesign): previously ANY teacher could
    # score ANY project's rubric. Assigned mentor only; admin exempt.
    project = db.query(models.Project).filter(models.Project.id == project_id).first()
    if project is not None:
        _require_assigned_mentor(user, project, db)
    if payload.teacher_score > evaluation.max_marks:
        raise HTTPException(status_code=400, detail=f"Score cannot exceed max marks ({evaluation.max_marks})")
    evaluation.teacher_score = payload.teacher_score
    evaluation.comments = payload.comments
    db.commit()
    db.refresh(evaluation)
    log_event(user.id, "evaluation_score", "project", project_id,
              {"criterion": evaluation.criterion, "score": payload.teacher_score})
    return evaluation


@router.get("/summary")
def evaluation_summary(
    project_id: int,
    user: models.User = Depends(require_role(models.UserRole.teacher, models.UserRole.admin, models.UserRole.student)),
    db: Session = Depends(get_db),
):
    project = db.query(models.Project).filter(models.Project.id == project_id).first()
    if project is not None and not _can_access_project(user, project, db):
        raise HTTPException(status_code=403, detail="You cannot view evaluations for this project")
    evaluations = db.query(models.Evaluation).filter(models.Evaluation.project_id == project_id).all()
    total_max = sum(e.max_marks for e in evaluations)
    total_scored = sum(e.teacher_score for e in evaluations if e.teacher_score is not None)
    scored_count = sum(1 for e in evaluations if e.teacher_score is not None)
    return {
        "project_id": project_id,
        "total_max": total_max,
        "total_scored": total_scored,
        "scored_criteria": scored_count,
        "total_criteria": len(evaluations),
        "percent": round(100 * total_scored / total_max, 1) if total_max else 0,
    }


# ---- Mentor final evaluations (redesign) ----

@final_router.get("/final-evaluations", response_model=List[schemas.FinalEvaluationOut])
def list_final_evaluations(
    user: models.User = Depends(require_role(models.UserRole.teacher, models.UserRole.admin, models.UserRole.coordinator)),
    db: Session = Depends(get_db),
):
    """Previously submitted final evaluations. Mentors see only their own
    groups' evaluations; admins/coordinators see all. The page joins these
    to /projects client-side for titles and group numbers."""
    query = db.query(models.FinalEvaluation)
    teacher = _teacher_profile_or_none(user, db)
    if teacher is not None:
        query = query.filter(models.FinalEvaluation.teacher_id == teacher.id)
    rows = query.order_by(models.FinalEvaluation.updated_at.desc()).all()
    return [_final_eval_out(ev) for ev in rows]


@final_router.get("/{project_id}/final-evaluation", response_model=schemas.FinalEvaluationDetail)
def get_final_evaluation(
    project_id: int,
    user: models.User = Depends(require_role(models.UserRole.teacher, models.UserRole.admin, models.UserRole.coordinator)),
    db: Session = Depends(get_db),
):
    project = db.query(models.Project).filter(models.Project.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    if not _can_access_project(user, project, db):
        raise HTTPException(status_code=403, detail="You cannot view the final evaluation for this project")
    ev = db.query(models.FinalEvaluation).filter(models.FinalEvaluation.project_id == project_id).first()
    return schemas.FinalEvaluationDetail(
        criteria=list(models.FINAL_EVALUATION_CRITERIA),
        score_min=models.FINAL_EVALUATION_MIN_SCORE,
        score_max=models.FINAL_EVALUATION_MAX_SCORE,
        total_max=models.FINAL_EVALUATION_TOTAL,
        evaluation=_final_eval_out(ev) if ev else None)


@final_router.put("/{project_id}/final-evaluation", response_model=schemas.FinalEvaluationOut)
def save_final_evaluation(
    project_id: int,
    payload: schemas.FinalEvaluationUpdate,
    user: models.User = Depends(require_role(models.UserRole.teacher, models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    """Save a draft, update it, or submit it final. Only the assigned
    mentor (admin exempt) and only for APPROVED projects — a proposal that
    isn't approved has nothing to finally evaluate. Scores are validated
    against the configured criteria (unknown criterion or a score outside
    1-10 is rejected); omitted criteria keep their previous score, and a
    null score clears that criterion. Saving a submitted evaluation keeps
    it submitted; submit=True stamps submitted_at."""
    project = db.query(models.Project).filter(models.Project.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    _require_assigned_mentor(user, project, db)
    if project.status != models.ProjectStatus.approved:
        raise HTTPException(
            status_code=400, detail="Final evaluation is only available once a proposal is approved")

    criteria = list(models.FINAL_EVALUATION_CRITERIA)
    for name, value in (payload.scores or {}).items():
        if name not in criteria:
            raise HTTPException(status_code=400, detail=f"Unknown evaluation criterion: {name}")
        if value is not None:
            try:
                numeric = float(value)
            except (TypeError, ValueError):
                raise HTTPException(status_code=400, detail=f"Score for '{name}' must be a number")
            if numeric < models.FINAL_EVALUATION_MIN_SCORE or numeric > models.FINAL_EVALUATION_MAX_SCORE:
                raise HTTPException(
                    status_code=400,
                    detail=f"Score for '{name}' must be between {models.FINAL_EVALUATION_MIN_SCORE} "
                           f"and {models.FINAL_EVALUATION_MAX_SCORE}")

    ev = db.query(models.FinalEvaluation).filter(models.FinalEvaluation.project_id == project_id).first()
    if ev is None:
        # Attribution stays with the assigned mentor even when an admin saves.
        ev = models.FinalEvaluation(project_id=project_id, teacher_id=project.teacher_id, status="draft")
        db.add(ev)
        db.flush()
    for name, value in (payload.scores or {}).items():
        row = db.query(models.FinalEvaluationScore).filter(
            models.FinalEvaluationScore.final_evaluation_id == ev.id,
            models.FinalEvaluationScore.criterion == name).first()
        if value is None:
            if row is not None:
                db.delete(row)
        elif row is None:
            db.add(models.FinalEvaluationScore(
                final_evaluation_id=ev.id, criterion=name, score=float(value)))
        else:
            row.score = float(value)
    if "overall_remarks" in payload.model_fields_set:
        ev.overall_remarks = payload.overall_remarks
    if payload.submit or ev.status == "submitted":
        ev.status = "submitted"
        ev.submitted_at = datetime.datetime.utcnow()
    else:
        ev.status = "draft"
    db.commit()
    db.refresh(ev)
    log_event(user.id, "final_evaluation_save", "project", project_id, {"status": ev.status})
    return _final_eval_out(ev)
