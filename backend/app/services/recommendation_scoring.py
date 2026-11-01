"""Transparent, rule-based project-idea recommendation scoring.

This module is deliberately NOT an AI engine: it makes no LLM, embedding,
or network call of any kind, so scoring one student is O(number of active
ideas) and scoring 300 students is 300 independent O(ideas) passes with
no external API quota, latency, or cost. There is intentionally NO cache:
results are recomputed from the current profile and catalogue on every
request, so a profile edit or catalogue change is visible immediately
with no invalidation logic to get wrong.

Formula (weights are fixed by the product brief; do not change them
without a demonstrable technical issue — there is none):

    overall = 0.35 * skills + 0.20 * domain + 0.15 * interests
              + 0.15 * year + 0.15 * difficulty

Every factor is normalised to 0-100 and the overall is rounded to one
decimal place. The same formulas are ported verbatim to Demo Mode
(frontend/src/lib/demo/recommendations.ts); any change here must be
mirrored there, and the demo-check factor-sum test guards the weights.

Factor definitions
------------------
SKILLS (0.35): case-insensitive matching of the student's skills against
  the idea's required skills, with alias expansion ("js" -> "javascript",
  "ml" -> "machine learning", etc.) and substring containment in either
  direction (minimum 3 characters, so "c" does not match everything).
  score = 100 * matched_required / required. If the idea lists no
  required skills the score is 50 (neutral) — not 100, because "no
  requirements" is not evidence of a fit. `matching_skills` lists the
  idea's required skills that matched; `missing_skills` lists the rest.
  A skill is never in both lists, and a missing skill is never claimed
  as possessed — the explanation names missing skills as "to learn".

DOMAIN (0.20): 100 if the idea's domain is in the student's
  preferred_domains, 50 if the student has no preferred domains (neutral
  — no preference stated), otherwise 20 (not 0, so a strong skill match
  can still surface an idea outside the student's stated domains).

INTERESTS (0.15): token overlap between the student's interests and the
  idea's tags + title + description. Interests are split into words,
  stopwords are removed, matching is case-insensitive:
  score = 100 * overlapping_interest_tokens / interest_tokens, capped
  at 100. Empty interests -> 50 neutral.

YEAR (0.15): academic years are ordered FE < SE < TE < BE. 100 if the
  student's year is in the idea's suggested_years; otherwise the score
  falls with distance to the nearest suggested year: adjacent = 60,
  two away = 30, three away = 10. Unknown student year or an empty
  suggested_years list -> 50 neutral.

DIFFICULTY (0.15): levels are ordered Beginner < Intermediate <
  Advanced. Same level = 100; idea one level above the student = 55
  (a stretch, flagged in the explanation); one level below = 75; two
  levels above = 25; two levels below = 50. Unknown student experience
  level -> 50 neutral. An Advanced idea shown to a Beginner always
  carries an explicit skill-gap note in the explanation; it is never
  hidden silently and never presented as already within reach.
"""

import re

WEIGHTS = {
    "skills": 0.35,
    "domain": 0.20,
    "interests": 0.15,
    "year": 0.15,
    "difficulty": 0.15,
}

YEAR_ORDER = ["FE", "SE", "TE", "BE"]
DIFFICULTY_ORDER = ["Beginner", "Intermediate", "Advanced"]

_ALIASES = {
    "js": "javascript",
    "ml": "machine learning",
    "ai": "artificial intelligence",
    "cv": "computer vision",
    "nlp": "natural language processing",
    "db": "database",
    "sql": "sql",
    "html": "html",
    "css": "css",
    "py": "python",
    "ts": "typescript",
    "reactjs": "react",
    "node": "nodejs",
    "node.js": "nodejs",
}

_STOPWORDS = {
    "a", "an", "the", "and", "or", "of", "to", "for", "in", "on", "with",
    "using", "use", "based", "build", "building", "system", "app",
    "application", "project", "that", "is", "are", "by", "from", "into",
}


def _norm(text):
    return re.sub(r"[^a-z0-9+#. ]", " ", str(text or "").lower()).strip()


def _canonical(skill):
    n = _norm(skill)
    return _ALIASES.get(n, n)


def _skill_matches(required, student_skill):
    """Exact (alias-expanded) or substring match, either direction."""
    r, s = _canonical(required), _canonical(student_skill)
    if not r or not s:
        return False
    if r == s:
        return True
    if len(r) >= 3 and len(s) >= 3 and (r in s or s in r):
        return True
    # Token-subset: "machine learning" matches a student skill phrase
    # containing both words, and vice versa.
    rt, st = set(r.split()), set(s.split())
    if len(rt) > 1 and rt <= st:
        return True
    if len(st) > 1 and st <= rt:
        return True
    return False


def _tokens(text):
    return [t for t in re.split(r"[^a-z0-9]+", _norm(text)) if t and t not in _STOPWORDS]


def _score_skills(student_skills, required_skills):
    required = [s for s in (required_skills or []) if str(s).strip()]
    if not required:
        return 50.0, [], []
    student = [s for s in (student_skills or []) if str(s).strip()]
    matching, missing = [], []
    for req in required:
        if any(_skill_matches(req, s) for s in student):
            matching.append(req)
        else:
            missing.append(req)
    return round(100.0 * len(matching) / len(required), 1), matching, missing


def _score_domain(preferred_domains, idea_domain):
    prefs = [str(d).strip().lower() for d in (preferred_domains or []) if str(d).strip()]
    if not prefs:
        return 50.0
    return 100.0 if (idea_domain or "").strip().lower() in prefs else 20.0


def _score_interests(interests, idea):
    interest_tokens = []
    for item in interests or []:
        interest_tokens.extend(_tokens(item))
    if not interest_tokens:
        return 50.0
    idea_tokens = set()
    for field in (idea.get("tags") or []) + [idea.get("title", ""), idea.get("description", "")]:
        idea_tokens.update(_tokens(field))
    overlap = sum(1 for t in interest_tokens if t in idea_tokens)
    return round(min(100.0, 100.0 * overlap / len(interest_tokens)), 1)


def _score_year(student_year, suggested_years):
    suggested = [str(y).strip().upper() for y in (suggested_years or []) if str(y).strip()]
    year = str(student_year or "").strip().upper()
    if year not in YEAR_ORDER or not suggested:
        return 50.0
    if year in suggested:
        return 100.0
    dist = min(abs(YEAR_ORDER.index(year) - YEAR_ORDER.index(y)) for y in suggested if y in YEAR_ORDER)
    return {1: 60.0, 2: 30.0, 3: 10.0}.get(dist, 50.0)


def _score_difficulty(student_level, idea_level):
    if student_level not in DIFFICULTY_ORDER or idea_level not in DIFFICULTY_ORDER:
        return 50.0
    diff = DIFFICULTY_ORDER.index(idea_level) - DIFFICULTY_ORDER.index(student_level)
    return {0: 100.0, 1: 55.0, -1: 75.0, 2: 25.0, -2: 50.0}[diff]


def score_idea(profile, idea):
    """Score one idea for one student.

    profile: dict with skills, interests, preferred_domains, year,
        experience_level. idea: dict with title, description, domain,
        required_skills, suggested_years, difficulty, tags.
    Returns dict with overall, breakdown, matching_skills,
    missing_skills, explanation. Never raises for an incomplete profile:
    missing fields fall back to the documented neutral 50s.
    """
    skills_score, matching, missing = _score_skills(
        profile.get("skills"), idea.get("required_skills"))
    domain_score = _score_domain(profile.get("preferred_domains"), idea.get("domain"))
    interest_score = _score_interests(profile.get("interests"), idea)
    year_score = _score_year(profile.get("year"), idea.get("suggested_years"))
    difficulty_score = _score_difficulty(profile.get("experience_level"), idea.get("difficulty"))

    breakdown = {
        "skills": skills_score,
        "domain": domain_score,
        "interests": interest_score,
        "year": year_score,
        "difficulty": difficulty_score,
    }
    overall = round(
        WEIGHTS["skills"] * skills_score
        + WEIGHTS["domain"] * domain_score
        + WEIGHTS["interests"] * interest_score
        + WEIGHTS["year"] * year_score
        + WEIGHTS["difficulty"] * difficulty_score,
        1,
    )

    parts = []
    if matching:
        parts.append(f"you already have {', '.join(matching)}")
    else:
        parts.append("it introduces new skills for you")
    if profile.get("preferred_domains") and (idea.get("domain") or "") in profile["preferred_domains"]:
        parts.append(f"it is in {idea.get('domain')}, one of your preferred domains")
    if profile.get("year") and profile["year"] in (idea.get("suggested_years") or []):
        parts.append(f"it is suggested for {profile['year']} students")
    explanation = (
        "This project is recommended because " + " and ".join(parts) + "."
    )
    if missing:
        explanation += f" Skills to learn first: {', '.join(missing)}."
    if (
        profile.get("experience_level") == "Beginner"
        and idea.get("difficulty") == "Advanced"
    ):
        explanation += (
            " Skill gap note: this is an Advanced project and you are at "
            "Beginner level — treat it as a stretch goal and learn the "
            "missing skills above before starting, or pick an "
            "Intermediate idea first."
        )
    elif (
        profile.get("experience_level") in DIFFICULTY_ORDER
        and idea.get("difficulty") in DIFFICULTY_ORDER
        and DIFFICULTY_ORDER.index(idea["difficulty"]) > DIFFICULTY_ORDER.index(profile["experience_level"])
    ):
        explanation += " This is a stretch above your current level — plan extra time to learn the missing skills."

    return {
        "overall": overall,
        "breakdown": breakdown,
        "matching_skills": matching,
        "missing_skills": missing,
        "explanation": explanation,
    }
