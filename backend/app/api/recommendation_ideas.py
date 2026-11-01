"""Catalogue management for the recommendation engine.

Admins and coordinators (the app's administrative roles) may add, edit,
activate, and deactivate project ideas. Teachers and students get a 403
from the role guard. DELETE deactivates rather than hard-deleting, so
past recommendations stay explainable and an idea can be restored.
Historical projects are never touched here — this router only ever
queries the project_ideas table.
"""

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..core.database import get_db
from ..core.deps import require_role

router = APIRouter(prefix="/recommendation-ideas", tags=["recommendation-ideas"])

_MANAGERS = require_role(models.UserRole.admin, models.UserRole.coordinator)


@router.get("", response_model=List[schemas.ProjectIdeaOut])
def list_ideas(
    include_inactive: bool = False,
    user: models.User = Depends(_MANAGERS),
    db: Session = Depends(get_db),
):
    ideas = db.query(models.ProjectIdea).all()
    if not include_inactive:
        ideas = [i for i in ideas if i.is_active]
    return sorted(ideas, key=lambda i: i.id)


@router.post("", response_model=schemas.ProjectIdeaOut, status_code=201)
def create_idea(
    payload: schemas.ProjectIdeaCreate,
    user: models.User = Depends(_MANAGERS),
    db: Session = Depends(get_db),
):
    idea = models.ProjectIdea(
        title=payload.title, description=payload.description,
        domain=payload.domain, required_skills=payload.required_skills,
        suggested_years=payload.suggested_years, difficulty=payload.difficulty,
        technologies=payload.technologies,
        learning_objectives=payload.learning_objectives, tags=payload.tags,
        is_active=True, created_by_id=user.id)
    db.add(idea)
    db.commit()
    db.refresh(idea)
    return idea


@router.put("/{idea_id}", response_model=schemas.ProjectIdeaOut)
def update_idea(
    idea_id: int,
    payload: schemas.ProjectIdeaUpdate,
    user: models.User = Depends(_MANAGERS),
    db: Session = Depends(get_db),
):
    idea = db.query(models.ProjectIdea).filter(models.ProjectIdea.id == idea_id).first()
    if not idea:
        raise HTTPException(status_code=404, detail="Project idea not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(idea, field, value)
    db.commit()
    db.refresh(idea)
    return idea


@router.delete("/{idea_id}", response_model=schemas.ProjectIdeaOut)
def deactivate_idea(
    idea_id: int,
    user: models.User = Depends(_MANAGERS),
    db: Session = Depends(get_db),
):
    """Deactivation, not hard delete: the idea disappears from student
    recommendations but remains in the catalogue for reactivation."""
    idea = db.query(models.ProjectIdea).filter(models.ProjectIdea.id == idea_id).first()
    if not idea:
        raise HTTPException(status_code=404, detail="Project idea not found")
    idea.is_active = False
    db.commit()
    db.refresh(idea)
    return idea
