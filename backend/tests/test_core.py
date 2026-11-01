"""Backend tests that need no live database: group rules, zip validation,
embedding padding, LLM JSON extraction, and the verified seed data."""
import io
import json
import os
import subprocess
import sys
import zipfile

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.services import ai as ai_service  # noqa: E402
from app.services import embeddings  # noqa: E402
from app.services import storage  # noqa: E402
from app.services.rules import (  # noqa: E402
    validate_group_size, validate_member_batch_against_group, validate_same_batch,
)


class P:
    def __init__(self, batch):
        self.batch = batch


def test_group_size_cap():
    validate_group_size(4)
    with pytest.raises(ValueError, match="capped at 4"):
        validate_group_size(5)


def test_same_batch_rule():
    validate_same_batch([P("B1"), P("B1"), P(None)])
    with pytest.raises(ValueError, match="same batch"):
        validate_same_batch([P("B1"), P("B2")])
    validate_member_batch_against_group("B1", "B1")
    with pytest.raises(ValueError, match="batch B2"):
        validate_member_batch_against_group("B1", "B2")


def _zip_bytes(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, content in files.items():
            zf.writestr(name, content)
    return buf.getvalue()


def test_zip_manifest_and_diff():
    data = _zip_bytes({"main.py": "print(1)", "README.md": "# hi"})
    manifest = storage.validate_and_read_manifest(data)
    assert len(manifest) == 2
    assert {f["name"] for f in manifest} == {"main.py", "README.md"}
    added, modified, removed = storage.compute_diff(manifest, manifest)
    assert (added, modified, removed) == ([], [], [])
    data2 = _zip_bytes({"main.py": "print(2)", "app.py": "x=1"})
    added, modified, removed = storage.compute_diff(manifest, storage.validate_and_read_manifest(data2))
    assert added == ["app.py"] and modified == ["main.py"] and removed == ["README.md"]


def test_zip_slip_rejected():
    with pytest.raises(storage.UploadRejected, match="Unsafe"):
        storage.validate_and_read_manifest(_zip_bytes({"../evil.py": "x"}))


def test_bad_zip_rejected():
    with pytest.raises(storage.UploadRejected):
        storage.validate_and_read_manifest(b"not a zip")


def test_code_text_extraction_skips_node_modules():
    data = _zip_bytes({"src/main.py": "def main(): pass", "node_modules/x.js": "junk",
                       "photo.png": "not text"})
    text = storage.extract_code_text_from_bytes(data)
    assert "def main" in text and "junk" not in text


def test_embedding_padding_preserves_cosine():
    v = [1.0, 0.0]
    padded = embeddings._pad(v)
    assert len(padded) == embeddings.EMBEDDING_DIM
    assert padded[0] == 1.0 and padded[1] == 0.0


def test_llm_json_extraction():
    assert ai_service._extract_json('[{"a": 1}]') == [{"a": 1}]
    assert ai_service._extract_json('```json\n{"x": 2}\n```') == {"x": 2}
    with pytest.raises(Exception):
        ai_service._extract_json("not json at all")


def test_seed_data_verified():
    path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                        "app", "data", "historical_projects.json")
    with open(path, encoding="utf-8") as f:
        records = json.load(f)
    assert len(records) == 80
    for r in records:
        assert (r.get("title") or "").strip()
        assert (r.get("description") or "").strip()
        assert "mentor" not in r  # mentor names were not in the source extract


def test_proposal_cap_default_is_three():
    """Students submit up to 3 proposals initially; the mentor approves one
    and rejects the rest, so milestones/uploads focus on that one."""
    env = dict(os.environ, DATABASE_URL="postgresql://user:pass@localhost:5432/test",
               SECRET_KEY="test-secret")
    env.pop("MAX_ACTIVE_PROJECTS_PER_STUDENT", None)
    result = subprocess.run(
        [sys.executable, "-c",
         "from app.core.config import MAX_ACTIVE_PROJECTS_PER_STUDENT; print(MAX_ACTIVE_PROJECTS_PER_STUDENT)"],
        cwd=os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
        env=env, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == "3"


def test_single_coordinator_rules():
    """The replace-coordinator endpoint must exist (singleton rule), and
    announcement writes must be restricted to the coordinator role."""
    from app.api import admin as admin_api, announcements as ann_api
    from app import models
    paths = {getattr(r, "path", None) for r in admin_api.router.routes}
    assert "/admin/coordinator" in paths
    assert ann_api.MANAGERS == (models.UserRole.coordinator,)


def test_sqlite_refused_at_startup():
    env = dict(os.environ, DATABASE_URL="sqlite:///./x.db")
    result = subprocess.run(
        [sys.executable, "-c", "import app.core.config"],
        cwd=os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
        env=env, capture_output=True, text=True)
    assert result.returncode != 0
    assert "SQLite is not supported" in result.stderr


def test_project_domains_exact():
    """New proposals use exactly the seven fixed domains (frontend and
    backend share these strings)."""
    from app import schemas
    assert list(schemas.PROJECT_DOMAINS) == [
        "Artificial Intelligence & Machine Learning",
        "Web Development",
        "Mobile Application Development",
        "Internet of Things & Embedded Systems",
        "Data Science & Analytics",
        "Cybersecurity & Networks",
        "Other / Interdisciplinary",
    ]


def test_domain_validation_rejects_free_text():
    from pydantic import ValidationError
    from app import schemas
    schemas.ProjectCreate(title="T", description="D", domain="Web Development")
    with pytest.raises(ValidationError):
        schemas.ProjectCreate(title="T", description="D", domain="AI/ML")
    schemas.ProjectResubmit(title="T", description="D", domain=None)


def test_group_proposal_rules_constants():
    """One group: max 3 proposals, one approval, high-similarity warning
    at 70% — the numbers the frontend and the report both cite."""
    from app.api import projects as projects_api
    assert projects_api.MAX_PROPOSALS_PER_GROUP == 3
    assert projects_api.HIGH_SIMILARITY_THRESHOLD == 70.0
    from app import models
    assert models.ProjectStatus.under_review.value == "under_review"
    assert models.ProjectStatus.not_selected.value == "not_selected"


def test_tfidf_similarity_scores_are_real():
    """The similarity engine behind Check Similarity: identical text
    scores ~100%, unrelated text scores low, and a stop-word-only corpus
    returns zeros instead of raising."""
    from types import SimpleNamespace
    from app.api.projects import _tfidf_description_scores
    candidates = [
        SimpleNamespace(description="Smart attendance using face recognition for classrooms"),
        SimpleNamespace(description="Quantum entanglement in photonic crystals"),
    ]
    scores = _tfidf_description_scores(
        "Smart attendance using face recognition for classrooms", candidates)
    assert scores[0] > 0.9
    assert scores[1] < 0.1
    empty = _tfidf_description_scores("the and of", [SimpleNamespace(description="the of")])
    assert empty == [0.0]


def test_final_evaluation_criteria():
    """Mentor final evaluation: 7 scored criteria x 1-10 = 70 total.
    Overall Remarks is free text, deliberately NOT a scored criterion,
    and the criteria are not presented as an official college rubric."""
    from app import models
    assert models.FINAL_EVALUATION_CRITERIA == [
        "Problem Definition", "Innovation", "Technical Implementation",
        "Functionality", "Complexity", "Documentation", "Presentation",
    ]
    assert len(set(models.FINAL_EVALUATION_CRITERIA)) == 7
    assert models.FINAL_EVALUATION_MIN_SCORE == 1
    assert models.FINAL_EVALUATION_MAX_SCORE == 10
    assert models.FINAL_EVALUATION_TOTAL == 70
    assert "Overall Remarks" not in models.FINAL_EVALUATION_CRITERIA


def test_review_feedback_rules():
    """Decline and reject require a reason (the student needs to know what
    to fix, and a rejection permanently closes the proposal). Approve and
    under-review may carry feedback but don't require it."""
    from app import models
    from app.api.projects import validate_review_feedback
    with pytest.raises(ValueError, match="requires feedback"):
        validate_review_feedback(models.ProjectStatus.declined, None)
    with pytest.raises(ValueError, match="requires feedback"):
        validate_review_feedback(models.ProjectStatus.rejected, "   ")
    assert validate_review_feedback(models.ProjectStatus.declined, "  Narrow the scope. ") == "Narrow the scope."
    assert validate_review_feedback(models.ProjectStatus.approved, None) is None
    assert validate_review_feedback(models.ProjectStatus.approved, "") is None
    assert validate_review_feedback(models.ProjectStatus.under_review, "Looking good") == "Looking good"


def test_proposal_detail_fields_parse():
    """New optional proposal detail fields parse, and old clients that
    don't send them still validate (detail fields never gate submission)."""
    from app import schemas
    p = schemas.ProjectCreate(title="T", description="D", domain="Web Development",
                              problem_statement="P", technologies="React")
    assert p.problem_statement == "P"
    assert p.proposed_solution is None
    assert schemas.ProjectCreate(title="T", description="D", domain="Web Development").technologies is None
    fe = schemas.FinalEvaluationUpdate(scores={"Innovation": 8}, overall_remarks="Good", submit=True)
    assert fe.scores["Innovation"] == 8 and fe.submit is True
