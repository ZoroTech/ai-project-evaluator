# Project Recommendation Engine — algorithm

> Separate from the similarity engine. The similarity engine
> (`GET /recommendations`) checks a submitted proposal against APPROVED
> HISTORICAL projects. This engine (`GET /recommendations/ideas`)
> suggests NEW project ideas from the curated `project_ideas` catalogue.
> Idea results always carry `source="suggestion"` and are never presented
> as approved or completed projects.

## Formula

```
overall = 0.35 × Skills + 0.20 × Domain + 0.15 × Interests
        + 0.15 × Academic Year + 0.15 × Difficulty
```

Every factor is 0–100; the overall is rounded to 1 decimal place.
Weights are fixed by the product brief. The implementation lives in
`recommendation_scoring.py` (pure Python, no imports beyond `re`) and is
ported verbatim to Demo Mode in
`frontend/src/lib/demo/recommendations.ts`.

## How each factor is calculated

| Factor | Calculation |
|---|---|
| Skills (0.35) | Case-insensitive match of student skills vs required skills, with alias expansion (`js`→`javascript`, `ml`→`machine learning`, …) and substring containment either way (≥3 chars), plus token-subset matching for multi-word skills. Score = 100 × matched ÷ required. No required skills → 50 (neutral, not 100). |
| Domain (0.20) | 100 if the idea's domain is in the student's preferred domains, 50 if the student stated no preferred domains, otherwise 20 (not 0, so a strong skill match can still surface). |
| Interests (0.15) | Student interests split into words, stopwords removed, overlapped against the idea's tags + title + description tokens. Score = 100 × overlapping ÷ interest tokens, capped at 100. No interests → 50. |
| Academic year (0.15) | Years ordered FE < SE < TE < BE. 100 if the student's year is in `suggested_years`; otherwise distance to the nearest suggested year: adjacent 60, two away 30, three away 10. Unknown year or empty list → 50. |
| Difficulty (0.15) | Levels ordered Beginner < Intermediate < Advanced. Same level 100; idea one level above 55 (stretch); one below 75; two above 25; two below 50. Unknown student experience → 50. |

## Explainability and skill gaps

Every result returns `matching_skills` (required skills the student has)
and `missing_skills` (required skills they do not) — the two lists are
always disjoint, and a missing skill is never claimed as possessed.
The `explanation` sentence names the matched skills, the domain
preference, and the year match, then lists skills to learn. An Advanced
idea shown to a Beginner always carries an explicit skill-gap note;
an idea one level above any student is flagged as a stretch.

## Catalogue

`backend/app/data/recommendation_ideas.json` (25 ideas) is seeded
idempotently by `app/seed.py` (`seed_recommendation_ideas`, skipped if
any idea exists). Admins and coordinators manage the catalogue via
`GET/POST/PUT/DELETE /recommendation-ideas`; DELETE deactivates rather
than hard-deleting. Students only ever see active ideas.

## Performance

Scoring is O(active ideas) per student, pure computation, no LLM,
embedding, or network call anywhere in this engine — so 300 students
cost 300 × O(ideas) in-memory passes and no external API requests.
There is intentionally no cache: results are recomputed per request,
so profile or catalogue edits are visible immediately and no cache
invalidation can go stale.

## Limitations

- Skill matching is lexical (aliases + substrings), not semantic: it
  will not know that "Keras" implies "TensorFlow" unless an alias says
  so. The alias table is the place to extend this.
- Interest matching is token overlap, so a well-written description
  scores higher than a terse one even for the same underlying idea.
- Scores are compatibility rankings, not predictions of success.
