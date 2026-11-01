from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..core.database import get_db
from ..core.deps import require_role
from ..services.audit import log_event

router = APIRouter(prefix="/projects/{project_id}/evaluations", tags=["evaluations"])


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
