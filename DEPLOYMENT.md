# Deployment guide — AI Project Evaluator

## 1. Supabase project (required)

1. Create a project at supabase.com (free tier is fine).
2. Project Settings → Database → copy the **pooler** connection string
   (port **6543**, "Transaction" mode). That is your `DATABASE_URL`.
   Replace the password placeholder with your database password.
3. Storage → create a **private** bucket named `project-uploads`.
   (The backend streams all downloads through itself, so bucket CORS never matters,
   and the service key never reaches the browser.)
4. Project Settings → API → copy the Project URL and the **service_role** key
   (never the anon key) for `SUPABASE_URL` / `SUPABASE_SERVICE_KEY`.
5. pgvector: the migration runs `CREATE EXTENSION IF NOT EXISTS vector`.
   If your project blocks that, enable the `vector` extension once from the
   Supabase SQL editor and re-run the migration.

## 2. Backend (managed Python hosting)

The included `render.yaml` deploys to Render. Equivalent steps anywhere else:

```bash
pip install -r requirements.txt
alembic upgrade head
python -m app.seed
uvicorn app.main:app --host 0.0.0.0 --port $PORT
```

Environment variables (see `backend/.env.example` for the full list):

| Variable | Required? | Notes |
|---|---|---|
| `DATABASE_URL` | Yes | Supabase pooler string, port 6543 |
| `SECRET_KEY` | Yes | Random 32-byte hex |
| `FRONTEND_ORIGINS` | Yes | Your Vercel domain(s), comma-separated |
| `FRONTEND_BASE_URL` | Yes | Used in email links |
| `BACKEND_BASE_URL` | Yes | Used for the Google redirect URI |
| `ADMIN_EMAILS` | Recommended | Comma-separated; these emails register as admin |
| `COORDINATOR_EMAILS` | Optional | These emails register as coordinator |
| `INSTITUTIONAL_EMAIL_DOMAIN` | Optional | Default `@pvppcoe.ac.in` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional | Google Cloud OAuth client (web) |
| `GOOGLE_REDIRECT_URI` | If Google used | Must match the redirect URI registered in Google Cloud exactly: `<BACKEND_BASE_URL>/auth/google/callback` |
| `SUPABASE_URL` / `SUPABASE_SERVICE_KEY` | If uploads used | Service key, server-side only |
| `AI_PROVIDER` (`gemini`/`openai`/`none`) + key | Optional | Without it: TF-IDF recommendations/similarity + rule-based estimates, labelled honestly |
| `SMTP_*` | Optional | Without it: reset/verification emails are skipped (links only printed if `ALLOW_DEV_EMAIL_PRINT=true` — never on a shared host) |

## 3. Frontend (Vercel)

Import the `frontend/` folder. Build command `npm run build`, output `dist`
(see `frontend/vercel.json`). Set one environment variable:

```
VITE_API_URL=https://your-backend-host
```

## 4. First-run order

1. Backend up → `alembic upgrade head` → `python -m app.seed` (expect `inserted=80`).
2. Create the admin account: register with an email listed in `ADMIN_EMAILS`.
3. Admin → Bulk Student Import: upload the roster CSV/XLSX.
4. Admin → Faculty Management: create faculty accounts.
5. Admin → Coordinator Management: create coordinator accounts (or use the allowlist).
6. Students register (institutional email) or sign in with Google (rostered students only).
7. Coordinator → Group Generation → publish groups → mentors review proposals.

## 5. Go-live checklist (run before demoing)

- [ ] `/health` returns ok on the deployed backend.
- [ ] Historical archive shows 80 projects in Admin → Historical Projects.
- [ ] A student can register, propose, and see the proposal as pending.
- [ ] A mentor can approve it (milestones + rubric appear automatically).
- [ ] A ZIP upload succeeds (needs Supabase Storage configured) and shows a diff.
- [ ] Google sign-in works end-to-end with a rostered student (needs Google OAuth configured).
- [ ] An AI recommendation returns results labelled with its source (needs AI configured,
      or confirm the TF-IDF fallback path instead).
- [ ] Coordinator report CSV downloads with real rows.

## 6. What is deliberately not in this package

- No Docker files, no `docker-compose.yml`, no SQLite fallback.
- No seed data beyond the 80 verified historical records.
- No mentor names in historical data (the source extract never contained them).
- No service-role key, password, or token anywhere in the code or docs.
