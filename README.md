# AI Project Evaluator

A completely new, from-scratch institutional mini-project evaluation platform.
It is **not** a patch of any previous project — the old project remains untouched
as a backup and reference for business logic and historical data only.

## Stack

| Layer | Technology |
|---|---|
| Frontend | React + TypeScript + Vite + Tailwind CSS v4 + Framer Motion + Three.js / React Three Fiber (one lazy-loaded hero element) |
| Backend | Python + FastAPI + SQLAlchemy + Alembic |
| Database | Supabase PostgreSQL + pgvector |
| Storage | Supabase Storage, private bucket `project-uploads` |
| Auth | Password + Google OAuth/OIDC, institutional-domain + roster verification |
| AI | Gemini / OpenAI (optional — TF-IDF + rule-based estimates when unconfigured) |
| Hosting | Vercel (frontend) + managed Python hosting (backend, see `render.yaml`) |

No Docker. No SQLite. The backend refuses to start without a PostgreSQL
`DATABASE_URL` and refuses SQLite URLs outright.

## Roles

- **Admin** — dashboard, bulk roster import, student directory, faculty management,
  coordinator management, academic structure, historical projects, analytics,
  announcements, system settings.
- **Project Coordinator** — dashboard, roster, group generation, group management,
  mentor assignment, mentor workload, progress monitoring, proposal oversight, reports.
- **Mentor** — dashboard, assigned groups, proposal reviews, milestone reviews,
  student feedback, project evaluations.
- **Student** — dashboard, profile & skills, my group, project gallery, past-year
  projects, AI recommendations, project comparison, proposal submission, similarity
  analysis, project workspace, milestones & tasks, document uploads, AI evaluation,
  AI viva preparation.

## Rules enforced by the server (not just the UI)

- Groups hold at most **4** students, from the **same batch** only.
- Incomplete groups stay in `needs_review` until a coordinator approves an exception.
- One mentor may supervise many groups.
- Students choose their own project topics; coordinators never pick topics.
- Historical projects come from the verified workbook extract (80 records) — never invented.
- Mentor names are admin-only; public/student gallery views never show them.

## Demo Mode (default — no backend needed)

The frontend ships with Demo Mode **on**. It runs entirely in the browser:
a local mock data layer answers every API call, and every change is saved to
`localStorage`, so edits survive a page refresh. No Supabase, no Google OAuth,
no email, no backend server — and no "Failed to fetch" errors.

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173 and sign in with one tap, or use these accounts
(password `Demo@123` for all four — fictional demonstration accounts):

| Role | Email |
|---|---|
| Admin | admin@demo.com |
| Coordinator | coordinator@demo.com |
| Mentor | mentor@demo.com |
| Student | student@demo.com |

Demo data: 39 students, 6 mentors, 10 groups, 20 historical projects and
10 current proposals (5 approved, 2 pending, 1 under review, 1 declined,
1 rejected), with milestones (completed, in progress and overdue),
evaluations, document uploads, 10 announcements and notifications — all
relationships kept consistent (each group has its correct mentor, each
proposal its correct group). The interface shows no demo branding: the
banner and reset control were removed from the UI, while reseeding stays
available internally through the demo store and the demo-check suite.

The interface uses a light academic-SaaS theme: white cards on a light
neutral background, blue/cyan accents, and the same design language across
all four roles.

Rules that hold in both Demo Mode and the live backend: bulk roster import is
admin-only; announcements are published by the coordinator (not the admin);
there is exactly one coordinator, replaceable from Admin → Coordinator
(the previous coordinator is demoted to faculty); faculty is always Computer
Engineering (no department field). Student workflow (group-based): student
self-registration is disabled — the admin creates student accounts and
students log in with college credentials; proposals belong to
coordinator-created groups, only the group leader submits, at most 3
proposals per group, exactly one approval per group (other pending proposals
become Not Selected), and submissions close once a proposal is approved;
the approved project drives Milestones and Document Uploads (no project
picker on those pages); student Projects shows only approved past-year
projects, with search and domain/year/semester filters and a detail view;
Check Similarity on the Proposal page compares a draft against the archive
(TF-IDF, or embeddings when configured) and never submits or rejects
anything; AI recommendations live inside proposal preparation, not as a
separate page.

Any seeded demo student or mentor can also sign in with password `Demo@123`
(useful for showing leader vs non-leader views, e.g. zoya.khan@demo.com leads
NextGen while arjun.nair@demo.com is its non-leader member).

Mentor workflow (same in both modes): teachers only ever see groups
assigned to them by the coordinator, and cannot create groups, change
membership or leaders, or assign themselves — those endpoints are
coordinator/admin only. Mentors review proposals (approve with comments,
decline with resubmittable feedback, reject with a required reason, or mark
Under Review), each decision notifying the group; approval still runs
through the single race-safe group lock, so only one proposal per group can
be approved. Milestone reads/updates and document downloads are scoped to
assigned projects, and mentors are notified of new submissions,
resubmissions, milestone updates and uploads. A milestone is flagged
Overdue when it is still incomplete after the week the next phase unlocked
(derived from the unlock schedule — no stored deadline exists).

Verify the demo layer any time (70 functional checks, no browser needed):

```powershell
cd frontend
npx esbuild demo-check/check.ts --bundle --platform=node --format=cjs --outfile=/tmp/demo-check.cjs --define:import.meta.env='{"VITE_DEMO_MODE":"true"}'
node /tmp/demo-check.cjs
```

### Switching to the live backend later

Set `VITE_DEMO_MODE=false` in `frontend/.env` (or your hosting dashboard) and
rebuild. Every page talks to the same `api()` client, which routes to
`fetch()` instead of the demo router — no page code changes needed. Demo Mode
lives in one place: `frontend/src/lib/demo/` (config, seed data, store,
router), and its router mirrors the backend's rules so the demo behaves like
the real system.

## Run locally

### 1. Backend

```powershell
cd backend
copy .env.example .env
notepad .env
```

Fill in at minimum `DATABASE_URL` (your Supabase pooled connection string, port 6543)
and `SECRET_KEY` (generate one: `python -c "import secrets; print(secrets.token_hex(32))"`).
Optional keys (Google, Supabase Storage, AI, SMTP) are documented in `.env.example` —
the app runs without them, with honest fallbacks.

```powershell
pip install -r requirements.txt
alembic upgrade head
python -m app.seed
uvicorn app.main:app --reload
```

The API is on http://localhost:8000 (`/docs` for the interactive API reference).
The seed inserts the 80 verified historical projects (idempotent — re-running skips
existing titles).

### 2. Frontend

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Register a teacher account first (institutional email
only), then a student account. Admin accounts come from the `ADMIN_EMAILS`
allowlist; coordinator accounts from `ADMIN_EMAILS`/`COORDINATOR_EMAILS` or the
admin's Coordinator Management page.

## Honest status

- Backend: 10/10 tests pass (no live DB needed), app boots, 66 API paths live,
  Alembic renders 19 CREATE TABLE statements + pgvector extension + HNSW cosine index.
- Frontend: `tsc --noEmit` clean, `vite build` clean, preview smoke test 200 on
  `/`, `/login`, `/gallery`, `/student`, `/admin`.
- **Not yet tested live** (needs your own Supabase project + keys): real Supabase
  PostgreSQL/Storage, real Google OAuth round-trip, real Gemini/OpenAI calls.
  Run the go-live checklist in `DEPLOYMENT.md` before demoing those paths.

## Project layout

```
backend/
  app/
    core/        # config (Postgres-only), database, security (JWT + Google JWKS), role guards
    services/    # group rules, AI (Gemini/OpenAI), embeddings (pgvector), storage (zip validation + Supabase), email, audit, notifications
    api/         # auth, students, teachers, projects, evaluations, recommendations,
                 # uploads, groups, roster, notifications, announcements, sponsored, admin, coordinator, academic
    data/        # historical_projects.json — the 80 verified records (data only)
    seed.py      # idempotent historical seeder
  alembic/       # 0001_initial (pgvector + all tables + HNSW index)
  tests/         # 10 tests, no live DB
frontend/
  src/
    components/  # design system (ui.tsx), Shell (role nav + notifications), Orb (lazy 3D hero), ProjectSelect, ReviewModal
    lib/         # api client + auth context
    pages/       # Landing, auth screens, public gallery, and all 39 role pages
```

## Design

AURA direction: carbon blue / midnight navy / electric cobalt / cyan highlights /
subtle lavender, liquid-glass surfaces, kinetic typography, one lightweight 3D hero
(capped pixel ratio, no post-processing — built for ordinary laptops). No generic
admin templates, no rounded white cards, no cluttered sidebars, no animation on
every element.

### Theme toggle (light / dark)
Every screen has a light/dark switch (dashboard header, Landing, Login,
Gallery, Forgot/Reset). **Dark is the default** — the original black theme —
and the choice persists in localStorage (`ape_theme`) and applies before
first paint via a small script in `frontend/index.html`, so there is no flash
on load. The light theme is the bright academic-SaaS palette (white cards,
slate-50 background, blue #2563EB accents); dark mode re-skins the same pages
through a `.dark` override block at the end of `frontend/src/index.css`, so
both themes share one codebase.
