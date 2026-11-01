"""Tests for the project recommendation engine (separate from similarity).

Pure scoring tests need no database. Endpoint behaviour is tested with
small fake sessions (the real app is PostgreSQL-only, so no sqlite
fixture is possible here); role enforcement is tested through the same
require_role guard the endpoints declare.
"""
import os
import sys
import types

import pytest
from fastapi import HTTPException

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import schemas  # noqa: E402
from app.api import recommendations as rec_api  # noqa: E402
from app.api import students as students_api  # noqa: E402
from app.core.deps import require_role  # noqa: E402
from app.services import recommendation_scoring as scoring  # noqa: E402


def profile(**kw):
    base = {"skills": [], "interests": [], "preferred_domains": [],
            "year": None, "experience_level": None}
    base.update(kw)
    return base


def idea(**kw):
    base = {"title": "Test Idea", "description": "A python web app for data analysis",
            "domain": "Web Development", "required_skills": [],
            "suggested_years": [], "difficulty": "Beginner", "tags": []}
    base.update(kw)
    return base


def test_weights_sum_to_one():
    assert abs(sum(scoring.WEIGHTS.values()) - 1.0) < 1e-9
    assert scoring.WEIGHTS == {"skills": 0.35, "domain": 0.20, "interests": 0.15,
                               "year": 0.15, "difficulty": 0.15}


def test_hand_computed_overall():
    # Skills 100 (2/2), domain 100, interests 100 (both tokens hit),
    # year 100, difficulty 100 -> overall exactly 100.
    r = scoring.score_idea(
        profile(skills=["Python", "SQL"], interests=["data analysis"],
                preferred_domains=["Web Development"], year="SE",
                experience_level="Beginner"),
        idea(required_skills=["Python", "SQL"], suggested_years=["SE"],
             difficulty="Beginner", tags=["data"]))
    assert r["overall"] == 100.0
    assert r["breakdown"] == {"skills": 100.0, "domain": 100.0,
                              "interests": 100.0, "year": 100.0, "difficulty": 100.0}
    # Hand-computed mixed case: 0.35*50 + 0.20*20 + 0.15*50 + 0.15*60 + 0.15*100
    # = 17.5 + 4 + 7.5 + 9 + 15 = 53.0
    r = scoring.score_idea(
        profile(skills=["Python"], interests=[],
                preferred_domains=["Web Development"], year="SE",
                experience_level="Beginner"),
        idea(required_skills=["Python", "React"], domain="Data Science & Analytics",
             suggested_years=["TE"], difficulty="Beginner"))
    assert r["breakdown"]["skills"] == 50.0
    assert r["breakdown"]["domain"] == 20.0
    assert r["breakdown"]["interests"] == 50.0
    assert r["breakdown"]["year"] == 60.0
    assert r["breakdown"]["difficulty"] == 100.0
    assert r["overall"] == 53.0


def test_skill_alias_and_partial_match():
    r = scoring.score_idea(profile(skills=["JS", "ML"]),
                           idea(required_skills=["JavaScript", "Machine Learning"]))
    assert r["matching_skills"] == ["JavaScript", "Machine Learning"]
    assert r["missing_skills"] == []
    r = scoring.score_idea(profile(skills=["React Native"]),
                           idea(required_skills=["React"]))
    assert "React" in r["matching_skills"]


def test_skill_edge_cases():
    r = scoring.score_idea(profile(skills=[]), idea(required_skills=["Python"]))
    assert r["breakdown"]["skills"] == 0.0
    assert r["missing_skills"] == ["Python"]
    r = scoring.score_idea(profile(skills=["Python"]), idea(required_skills=[]))
    assert r["breakdown"]["skills"] == 50.0  # neutral, not 100
    # Missing skills are never reported as matching.
    r = scoring.score_idea(profile(skills=["Python"]),
                           idea(required_skills=["Python", "Docker"]))
    assert "Docker" in r["missing_skills"]
    assert "Docker" not in r["matching_skills"]
    assert set(r["matching_skills"]).isdisjoint(r["missing_skills"])


def test_domain_rules():
    assert scoring.score_idea(profile(preferred_domains=[]),
                              idea())["breakdown"]["domain"] == 50.0
    assert scoring.score_idea(profile(preferred_domains=["Web Development"]),
                              idea())["breakdown"]["domain"] == 100.0
    assert scoring.score_idea(profile(preferred_domains=["Data Science & Analytics"]),
                              idea())["breakdown"]["domain"] == 20.0


def test_interest_rules():
    r = scoring.score_idea(profile(interests=[]), idea(tags=["python"]))
    assert r["breakdown"]["interests"] == 50.0
    r = scoring.score_idea(profile(interests=["data analysis"]),
                           idea(description="A python web app for data analysis"))
    assert r["breakdown"]["interests"] == 100.0
    r = scoring.score_idea(profile(interests=["healthcare farming"]),
                           idea(description="A python web app for data analysis"))
    assert r["breakdown"]["interests"] == 0.0


def test_year_rules():
    assert scoring.score_idea(profile(year="SE"), idea(suggested_years=["SE"]))["breakdown"]["year"] == 100.0
    assert scoring.score_idea(profile(year="SE"), idea(suggested_years=["TE"]))["breakdown"]["year"] == 60.0
    assert scoring.score_idea(profile(year="FE"), idea(suggested_years=["TE"]))["breakdown"]["year"] == 30.0
    assert scoring.score_idea(profile(year="FE"), idea(suggested_years=["BE"]))["breakdown"]["year"] == 10.0
    assert scoring.score_idea(profile(year=None), idea(suggested_years=["SE"]))["breakdown"]["year"] == 50.0
    assert scoring.score_idea(profile(year="SE"), idea(suggested_years=[]))["breakdown"]["year"] == 50.0


def test_difficulty_rules_and_gap_note():
    cases = {("Beginner", "Beginner"): 100.0, ("Beginner", "Intermediate"): 55.0,
             ("Intermediate", "Beginner"): 75.0, ("Beginner", "Advanced"): 25.0,
             ("Advanced", "Beginner"): 50.0}
    for (student, lvl), expected in cases.items():
        r = scoring.score_idea(profile(experience_level=student), idea(difficulty=lvl))
        assert r["breakdown"]["difficulty"] == expected, (student, lvl)
    r = scoring.score_idea(profile(experience_level="Beginner"),
                           idea(difficulty="Advanced", required_skills=["TensorFlow"]))
    assert "Skill gap note" in r["explanation"]
    assert "TensorFlow" in r["explanation"]
    assert scoring.score_idea(profile(experience_level=None),
                              idea(difficulty="Advanced"))["breakdown"]["difficulty"] == 50.0


def test_schema_validation():
    with pytest.raises(Exception):
        schemas.ProjectIdeaCreate(title="X", description="Y", domain="Not a domain",
                                  difficulty="Beginner")
    with pytest.raises(Exception):
        schemas.ProjectIdeaCreate(title="X", description="Y",
                                  domain="Web Development", difficulty="Expert")
    with pytest.raises(Exception):
        schemas.ProjectIdeaCreate(title="X", description="Y",
                                  domain="Web Development", suggested_years=["XX"])
    ok = schemas.ProjectIdeaCreate(title="X", description="Y",
                                   domain="Web Development", difficulty="Beginner",
                                   suggested_years=["FE", "SE"])
    assert ok.domain == "Web Development"


# --- Fake-session endpoint tests -------------------------------------------

class _FakeQuery:
    def __init__(self, items):
        self._items = items

    def filter(self, *a, **kw):
        return self

    def order_by(self, *a, **kw):
        return self

    def all(self):
        return list(self._items)

    def first(self):
        return self._items[0] if self._items else None


class _FakeSession:
    def __init__(self, profile, ideas):
        self._profile = profile
        self._ideas = ideas

    def query(self, model):
        name = getattr(model, "__name__", "")
        if name == "StudentProfile":
            return _FakeQuery([self._profile] if self._profile else [])
        return _FakeQuery(self._ideas)

    def commit(self):
        pass

    def refresh(self, obj):
        pass


def _obj(**kw):
    return types.SimpleNamespace(**kw)


def test_student_cannot_change_own_year():
    prof = _obj(id=1, user_id=9, year="SE", skills=[], interests=[],
                preferred_domains=[], experience_level="Beginner",
                roll_number=None, branch=None, division=None, batch=None, github_url=None,
                preferred_technologies=[])
    payload = schemas.StudentProfileUpdate(year="BE", skills=["Python"])
    students_api.update_my_profile(payload, _obj(id=9), _FakeSession(prof, []))
    assert prof.year == "SE"  # unchanged despite the request
    assert prof.skills == ["Python"]


def test_catalogue_role_guard():
    admin_guard = require_role(__import__("app.models", fromlist=["UserRole"]).UserRole.admin,
                               __import__("app.models", fromlist=["UserRole"]).UserRole.coordinator)
    student = _obj(role=__import__("app.models", fromlist=["UserRole"]).UserRole.student)
    with pytest.raises(HTTPException) as exc:
        admin_guard(student)
    assert exc.value.status_code == 403
    admin = _obj(role=__import__("app.models", fromlist=["UserRole"]).UserRole.admin)
    assert admin_guard(admin) is admin


def test_student_ideas_endpoint_deactivated_excluded_and_limit():
    prof = _obj(user_id=9, year="SE", skills=["Python"], interests=[],
                preferred_domains=[], experience_level="Beginner")
    ideas = [
        _obj(id=i, title=f"Idea {i}", description="python app", domain="Web Development",
             required_skills=["Python"], suggested_years=["SE"], difficulty="Beginner",
             technologies=[], learning_objectives=[], tags=[], is_active=(i != 99),
             created_by_id=None)
        for i in [1, 2, 3, 4, 5, 6, 7, 99]
    ]
    results = rec_api.get_idea_recommendations(limit=5, user=_obj(id=9), db=_FakeSession(prof, ideas))
    assert len(results) == 5
    assert all(r.source == "suggestion" for r in results)
    assert all(r.id != 99 for r in results)
    scores = [r.overall for r in results]
    assert scores == sorted(scores, reverse=True)


def test_incomplete_profile_returns_results_no_400():
    prof = _obj(user_id=9, year=None, skills=[], interests=[],
                preferred_domains=[], experience_level=None)
    ideas = [_obj(id=1, title="Idea", description="app", domain="Web Development",
                  required_skills=["Python"], suggested_years=["SE"],
                  difficulty="Beginner", technologies=[], learning_objectives=[],
                  tags=[], is_active=True, created_by_id=None)]
    results = rec_api.get_idea_recommendations(limit=8, user=_obj(id=9), db=_FakeSession(prof, ideas))
    assert len(results) == 1
    assert results[0].breakdown.skills == 0.0
    assert results[0].breakdown.interests == 50.0


def test_missing_profile_404():
    with pytest.raises(HTTPException) as exc:
        rec_api.get_idea_recommendations(limit=8, user=_obj(id=9), db=_FakeSession(None, []))
    assert exc.value.status_code == 404
