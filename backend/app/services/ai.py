"""LLM features via Gemini or OpenAI (AI_PROVIDER). Never fake it: when
no provider is configured or a call fails, callers fall back to real
heuristics and label the result honestly (source: ai | heuristic).
"""
import json

import httpx

from ..core.config import (
    AI_PROVIDER, GEMINI_API_KEY, GEMINI_MODEL, OPENAI_API_KEY, OPENAI_MODEL,
)


class AIUnavailable(Exception):
    pass


def is_configured() -> bool:
    if AI_PROVIDER == "gemini":
        return bool(GEMINI_API_KEY)
    if AI_PROVIDER == "openai":
        return bool(OPENAI_API_KEY)
    return False


def _extract_json(text: str):
    text = text.strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[1] if "\n" in text else text
        if text.endswith("```"):
            text = text[:-3]
        if text.startswith("json"):
            text = text[4:]
    return json.loads(text.strip())


def _complete(prompt: str, max_tokens: int) -> str:
    if AI_PROVIDER == "gemini":
        if not GEMINI_API_KEY:
            raise AIUnavailable("GEMINI_API_KEY is not set")
        try:
            resp = httpx.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent",
                params={"key": GEMINI_API_KEY},
                json={"contents": [{"parts": [{"text": prompt}]}],
                      "generationConfig": {"maxOutputTokens": max_tokens}},
                timeout=60,
            )
            resp.raise_for_status()
            parts = resp.json()["candidates"][0]["content"]["parts"]
            return "".join(p.get("text", "") for p in parts)
        except AIUnavailable:
            raise
        except Exception as e:
            raise AIUnavailable(f"Gemini call failed: {e}")
    if AI_PROVIDER == "openai":
        if not OPENAI_API_KEY:
            raise AIUnavailable("OPENAI_API_KEY is not set")
        try:
            resp = httpx.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {OPENAI_API_KEY}"},
                json={"model": OPENAI_MODEL,
                      "messages": [{"role": "user", "content": prompt}],
                      "max_tokens": max_tokens},
                timeout=60,
            )
            resp.raise_for_status()
            return resp.json()["choices"][0]["message"]["content"]
        except AIUnavailable:
            raise
        except Exception as e:
            raise AIUnavailable(f"OpenAI call failed: {e}")
    raise AIUnavailable(f"AI_PROVIDER={AI_PROVIDER!r} is not a usable LLM provider")


def get_proposal_suggestions(title: str, description: str, domain: str, similar_titles) -> list:
    """Short, concrete suggestions for improving a draft proposal, grounded
    in the similar historical projects found. Returns [] when the LLM is
    not configured or the call fails — callers fall back to rule-based
    tips, never to fabricated content."""
    if not is_configured():
        return []
    similar_block = "\n".join(f"- {t}" for t in similar_titles) if similar_titles else "- (none found)"
    prompt = (
        "A student is preparing a mini-project proposal. Suggest up to 3 short, "
        "concrete improvements (one line each, no preamble, no numbering). "
        "Ground them in the similar past projects listed; do not invent features "
        "of those projects.\n"
        f"Draft title: {title}\nDraft domain: {domain}\nDraft description: {description}\n"
        f"Similar past projects:\n{similar_block}"
    )
    try:
        text = _complete(prompt, max_tokens=400)
    except Exception:
        return []
    lines = []
    for raw in text.splitlines():
        line = raw.strip().lstrip("-•*0123456789. ").strip()
        if line:
            lines.append(line)
        if len(lines) == 3:
            break
    return lines


def get_llm_recommendations(skills, interests, candidate_projects, limit=5):
    if not candidate_projects:
        return []
    projects_block = "\n".join(
        f'- id={p["id"]}: "{p["title"]}" (domain: {p["domain"]}) - {p["description"]}'
        for p in candidate_projects
    )
    prompt = f"""You are helping a college student choose a mini-project to build, \
from a fixed list of real, already-approved past projects. You must only \
recommend projects that appear in the list below - never invent one.

Student skills: {", ".join(skills) or "(none listed)"}
Student interests: {", ".join(interests) or "(none listed)"}

Available approved projects:
{projects_block}

Pick up to {limit} of the best-matching projects for this student, best \
match first. For each, give a match_score from 0-100 and a one-sentence, \
specific reason grounded in the student's actual skills/interests.

Respond with ONLY a JSON array, no other text, no markdown fences, in \
exactly this shape:
[{{"project_id": <int>, "match_score": <int 0-100>, "reason": "<string>"}}]
If nothing is a reasonable match, respond with an empty array: []
"""
    results = _extract_json(_complete(prompt, 1024))
    if not isinstance(results, list):
        raise ValueError("Expected a JSON array from the model")
    valid_ids = {p["id"] for p in candidate_projects}
    return [r for r in results if isinstance(r, dict) and r.get("project_id") in valid_ids][:limit]


def get_progress_assessment(project_title, notes, days_since_last_upload,
                            files_added, files_modified, files_removed, is_first_upload):
    if is_first_upload:
        change_desc = f"Initial upload: {len(files_added)} file(s)."
    else:
        change_desc = (
            f"{len(files_added)} file(s) added, {len(files_modified)} modified, "
            f"{len(files_removed)} removed since the last upload "
            f"({days_since_last_upload} day(s) ago)."
        )
    prompt = f"""A student team is submitting weekly progress increments for \
their college project "{project_title}". Assess whether this increment \
represents real, meaningful progress, based only on the information below \
(you cannot see the actual file contents).

Change summary: {change_desc}
Student's own notes for this increment: {notes or "(no notes provided)"}

Respond with ONLY JSON, no markdown fences, in exactly this shape:
{{"summary": "<1-2 sentence assessment, direct and specific>",
  "activity_level": "<one of: high, moderate, low, none>"}}
"""
    result = _extract_json(_complete(prompt, 300))
    if not isinstance(result, dict) or "activity_level" not in result:
        raise ValueError("Malformed response from the model")
    return result


def get_ai_project_review(title, description, domain, progress_percent, milestone_summary):
    prompt = f"""You are reviewing a college mini-project's current state for \
its student team. You do NOT have access to their source code or repository \
- only the information below. Do not claim anything about code quality, \
architecture, or testing that isn't supported by this information; if you \
can't assess something, say so rather than guessing.

Title: {title}
Domain: {domain}
Description: {description}
Tracked progress: {progress_percent}% of milestones completed
Milestone status: {milestone_summary}

Give a short, honest review based only on the above. Respond with ONLY JSON,
no markdown fences, in exactly this shape:
{{"summary": "<2-3 sentence overall assessment>",
  "strengths": ["<short phrase>", ...up to 3],
  "improvements": ["<short phrase>", ...up to 3],
  "health_score": <int 0-100, based on progress and proposal clarity only>}}
"""
    result = _extract_json(_complete(prompt, 1024))
    if not isinstance(result, dict) or "health_score" not in result:
        raise ValueError("Malformed response from the model")
    return result


def get_flowchart_definition(project_title, code_text):
    prompt = f"""Read the following source code from a student project called \
"{project_title}" and produce a high-level FLOWCHART of its main program \
flow - entry point, major steps/functions in the order they'd execute, and \
any significant decision points. Focus on the main flow a reader would care \
about, not every function - 8-15 nodes is far more useful than 60.

If the code has distinct user roles (separate login/auth paths, role-based \
routes/guards, or separate dashboards per role), make that the spine of the \
diagram: start at the shared entry point, branch by role, then show each \
role's main screens/actions as its own path. Only do this if the code \
actually shows role-based branching; don't invent roles.

Respond with ONLY JSON, no markdown fences, in exactly this shape:
{{"mermaid": "<a valid Mermaid.js 'flowchart TD' definition as a single string, using \\n for newlines>",
  "note": "<1 sentence on what this flowchart does and doesn't cover>"}}

Source code:
{code_text[:60000]}
"""
    result = _extract_json(_complete(prompt, 1500))
    if not isinstance(result, dict) or "mermaid" not in result or not result["mermaid"].strip():
        raise ValueError("Malformed response from the model")
    return result


def get_viva_questions(title, description, domain, progress_percent, milestone_summary, evaluation_summary):
    """Generates viva questions grounded in the student's real project data."""
    prompt = f"""You are preparing a student for their mini-project viva. The \
student built the project below. Write viva questions an examiner would \
actually ask about THIS project - its domain, design choices, implementation \
and results. Do not invent features the project doesn't claim.

Title: {title}
Domain: {domain}
Description: {description}
Tracked progress: {progress_percent}% of milestones completed
Milestone status: {milestone_summary}
Evaluation summary: {evaluation_summary}

Respond with ONLY JSON, no markdown fences, in exactly this shape:
{{"questions": ["<question>", ...8-12 questions],
  "tips": ["<short preparation tip>", ...up to 3]}}
"""
    result = _extract_json(_complete(prompt, 1200))
    if not isinstance(result, dict) or "questions" not in result:
        raise ValueError("Malformed response from the model")
    return result
