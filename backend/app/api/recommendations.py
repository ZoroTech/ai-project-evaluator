from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from sqlalchemy.orm import Session

from .. import models, schemas
from ..core.database import get_db
from ..core.deps import require_role
from ..services import ai as ai_service
from ..services import embeddings
from ..services import recommendation_scoring

router = APIRouter(prefix="/recommendations", tags=["recommendations"])


def _tfidf_recommendations(student, approved_projects, limit) -> List[schemas.RecommendationOut]:
    profile_text = " ".join((student.skills or []) + (student.interests or []))
    if not profile_text.strip() or not approved_projects:
        return []
    corpus = [profile_text] + [f"{p.domain} {p.title} {p.description}" for p in approved_projects]
    vectorizer = TfidfVectorizer(stop_words="english")
    tfidf_matrix = vectorizer.fit_transform(corpus)
    scores = cosine_similarity(tfidf_matrix[0:1], tfidf_matrix[1:]).flatten()
    feature_names = vectorizer.get_feature_names_out()
    profile_vector = tfidf_matrix[0].toarray().flatten()
    top_profile_terms = {
        feature_names[i] for i in profile_vector.argsort()[::-1][:8] if profile_vector[i] > 0
    }
    ranked = sorted(zip(approved_projects, scores), key=lambda x: x[1], reverse=True)[:limit]
    MIN_MEANINGFUL_SCORE = 0.15
    results = []
    for project, score in ranked:
        if score < MIN_MEANINGFUL_SCORE:
            continue
        project_words = set((project.title + " " + project.description + " " + project.domain).lower().split())
        overlap = sorted(top_profile_terms & project_words)
        reason = (f"Matches your listed skills/interests in: {', '.join(overlap)}" if overlap
                  else f"Related to your profile via overall topic similarity in the {project.domain} domain")
        results.append(schemas.RecommendationOut(
            project_id=project.id, title=project.title, domain=project.domain,
            match_score=round(float(score) * 100, 1), reason=reason, source="similarity"))
    return results


@router.get("", response_model=List[schemas.RecommendationOut])
def get_recommendations(
    limit: int = 5,
    user: models.User = Depends(require_role(models.UserRole.student)),
    db: Session = Depends(get_db),
):
    """Order: pgvector embeddings → LLM reasoning → TF-IDF. Only real
    approved projects are ever returned; the student's own projects are
    excluded. Every result says which path produced it."""
    student = db.query(models.StudentProfile).filter(models.StudentProfile.user_id == user.id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student profile not found")
    if not (student.skills or student.interests):
        raise HTTPException(
            status_code=400, detail="Add some skills and interests to your profile first")
    approved_projects = db.query(models.Project).filter(
        models.Project.status == models.ProjectStatus.approved).all()
    own_project_ids = {
        m.project_id for m in
        db.query(models.ProjectMember).filter(models.ProjectMember.student_id == student.id).all()
    }
    approved_projects = [p for p in approved_projects if p.id not in own_project_ids]
    if not approved_projects:
        return []

    if embeddings.provider_configured():
        try:
            query_vector = embeddings.embed_text(" ".join((student.skills or []) + (student.interests or [])))
            scored = db.query(
                models.Project,
                models.Project.embedding.cosine_distance(query_vector).label("dist"),
            ).filter(
                models.Project.status == models.ProjectStatus.approved,
                models.Project.id.in_([p.id for p in approved_projects]),
                models.Project.embedding.isnot(None),
            ).order_by(models.Project.embedding.cosine_distance(query_vector)).limit(limit).all()
            results = []
            for p, dist in scored:
                score = round((1.0 - float(dist)) * 100, 1)
                if score < 15:
                    continue
                results.append(schemas.RecommendationOut(
                    project_id=p.id, title=p.title, domain=p.domain, match_score=score,
                    reason="Semantic match to your listed skills and interests", source="embedding"))
            if results:
                return results
        except Exception as e:
            print(f"[recommendations] embedding path failed, falling back: {e}")

    if ai_service.is_configured():
        try:
            candidates = [{"id": p.id, "title": p.title, "domain": p.domain, "description": p.description}
                          for p in approved_projects]
            ai_results = ai_service.get_llm_recommendations(
                student.skills or [], student.interests or [], candidates, limit)
            if ai_results:
                by_id = {p.id: p for p in approved_projects}
                return [schemas.RecommendationOut(
                    project_id=r["project_id"], title=by_id[r["project_id"]].title,
                    domain=by_id[r["project_id"]].domain, match_score=float(r.get("match_score", 0)),
                    reason=r.get("reason", ""), source="ai") for r in ai_results]
        except Exception as e:
            print(f"[recommendations] LLM call failed, falling back to TF-IDF: {e}")

    return _tfidf_recommendations(student, approved_projects, limit)


# ---------------------------------------------------------------------------
# Project Recommendation Engine (separate from the similarity engine above).
#
# The endpoint above returns APPROVED HISTORICAL projects via embeddings /
# LLM / TF-IDF. The endpoints below return only curated SUGGESTION ideas
# from project_ideas, scored by the pure rule-based service — no LLM, no
# embeddings, no network. The two engines never share a result type:
# historical results carry source="similarity"/"embedding"/"ai", idea
# results always carry source="suggestion". Incomplete profiles are
# scored with the documented neutral 50s, never rejected with a 400.
# ---------------------------------------------------------------------------

def _profile_dict(student) -> dict:
    return {
        "skills": student.skills or [],
        "interests": student.interests or [],
        "preferred_domains": getattr(student, "preferred_domains", None) or [],
        "year": student.year,
        "experience_level": getattr(student, "experience_level", None),
    }


def _idea_dict(idea) -> dict:
    return {
        "title": idea.title,
        "description": idea.description,
        "domain": idea.domain,
        "required_skills": idea.required_skills or [],
        "suggested_years": idea.suggested_years or [],
        "difficulty": idea.difficulty,
        "tags": idea.tags or [],
    }


def _scored(idea, profile_dict) -> schemas.ScoredProjectIdeaOut:
    result = recommendation_scoring.score_idea(profile_dict, _idea_dict(idea))
    return schemas.ScoredProjectIdeaOut(
        id=idea.id, title=idea.title, description=idea.description,
        domain=idea.domain, required_skills=idea.required_skills or [],
        suggested_years=idea.suggested_years or [],
        difficulty=idea.difficulty, technologies=idea.technologies or [],
        learning_objectives=idea.learning_objectives or [],
        tags=idea.tags or [], is_active=idea.is_active,
        created_by_id=idea.created_by_id,
        overall=result["overall"], breakdown=result["breakdown"],
        matching_skills=result["matching_skills"],
        missing_skills=result["missing_skills"],
        explanation=result["explanation"], source="suggestion",
    )


def _own_student(user, db) -> models.StudentProfile:
    student = db.query(models.StudentProfile).filter(models.StudentProfile.user_id == user.id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student profile not found")
    return student


@router.get("/ideas", response_model=List[schemas.ScoredProjectIdeaOut])
def get_idea_recommendations(
    limit: int = 8,
    user: models.User = Depends(require_role(models.UserRole.student)),
    db: Session = Depends(get_db),
):
    """Top active suggestion ideas for the calling student, ranked by the
    weighted compatibility score, highest first. limit is clamped to 5..10."""
    student = _own_student(user, db)
    profile = _profile_dict(student)
    limit = max(5, min(10, limit))
    ideas = [i for i in db.query(models.ProjectIdea).all() if i.is_active]
    scored = sorted((_scored(i, profile) for i in ideas), key=lambda r: r.overall, reverse=True)
    return scored[:limit]


@router.get("/ideas/{idea_id}", response_model=schemas.ScoredProjectIdeaOut)
def get_idea_recommendation(
    idea_id: int,
    user: models.User = Depends(require_role(models.UserRole.student)),
    db: Session = Depends(get_db),
):
    student = _own_student(user, db)
    idea = db.query(models.ProjectIdea).filter(models.ProjectIdea.id == idea_id).first()
    if not idea or not idea.is_active:
        raise HTTPException(status_code=404, detail="Project idea not found")
    return _scored(idea, _profile_dict(student))
