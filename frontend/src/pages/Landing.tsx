import { lazy, Suspense, useMemo } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";

// The 3D hero is lazy-loaded so the Three.js bundle never blocks the
// first paint or the rest of the app.
const Orb = lazy(() => import("../components/Orb"));
import { get, type Project } from "../lib/api";
import { useApi } from "../components/ui";
import ThemeToggle from "../components/ThemeToggle";

const fadeUp = {
  initial: { opacity: 0, y: 24 },
  animate: { opacity: 1, y: 0 },
};

const FEATURES = [
  { title: "Proposal to approval, in one place", text: "Students propose their own topics, mentors review with structured feedback, and declined proposals come back with a clear resubmission path." },
  { title: "Groups that follow the rules", text: "Four students per group, same batch only, incomplete groups flagged for coordinator review. The rules are enforced by the server, not by hope." },
  { title: "Milestones that unlock on schedule", text: "Six phases unlock week by week across the semester, so progress tracking reflects the academic calendar, not just checkmarks." },
  { title: "AI review, labelled honestly", text: "AI evaluation, similarity analysis and viva preparation run on your real project data — and every AI result says so. Without AI keys, transparent rule-based estimates take over." },
  { title: "Real historical intelligence", text: "Eighty verified past-year projects from the actual workbook, searchable by domain — never invented records, never placeholder data." },
  { title: "Evidence, not vibes", text: "Versioned ZIP uploads with file-level diffs, rubric evaluations with teacher scores, and coordinator reports built from live data." },
];

const WORKFLOW = [
  { step: "01", title: "Students propose", text: "Pick your own topic, choose your mentor, form your team of up to four." },
  { step: "02", title: "Coordinators organise", text: "Import the roster, generate batch-correct groups, assign mentors, publish." },
  { step: "03", title: "Teams build in the open", text: "Weekly uploads, milestone updates, AI progress summaries, mentor feedback." },
  { step: "04", title: "Evaluation with evidence", text: "Rubric scoring against real uploads and milestones, plus AI viva preparation." },
];

export default function Landing() {
  const { data: gallery, loading, error } = useApi(() => get<Project[]>("/projects/gallery"), []);
  const stats = useMemo(() => {
    if (!gallery) return null;
    const domains = new Set(gallery.map((p) => p.domain));
    return { total: gallery.length, domains: domains.size };
  }, [gallery]);

  const showcase = (gallery || []).slice(0, 6);

  return (
    <div className="relative min-h-screen overflow-hidden bg-slate-50">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 left-1/4 h-96 w-96 rounded-full bg-blue-600/15 blur-3xl" />
        <div className="absolute right-0 top-1/3 h-80 w-80 rounded-full bg-cyan-500/10 blur-3xl" />
        <div className="absolute bottom-0 left-0 h-72 w-72 rounded-full bg-violet-500/10 blur-3xl" />
      </div>

      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 font-display text-base font-bold text-white shadow-md">A</span>
          <span className="font-display text-lg font-semibold tracking-tight text-slate-900">AI Project Evaluator</span>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link to="/gallery" className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-700 hover:bg-slate-100">Browse projects</Link>
          <Link to="/login" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-[0_8px_24px_-8px_rgba(37,99,235,0.8)] hover:bg-blue-500">Log in</Link>
        </div>
      </header>

      {/* Hero */}
      <section className="relative z-10 mx-auto grid max-w-6xl items-center gap-10 px-4 pb-20 pt-10 sm:px-6 lg:grid-cols-[1.15fr_0.85fr] lg:pt-16">
        <div>
          <motion.p {...fadeUp} transition={{ duration: 0.5 }} className="inline-flex rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-1 text-xs font-medium text-blue-700">
            Institutional access · Mini-project evaluation, rebuilt
          </motion.p>
          <motion.h1
            {...fadeUp} transition={{ duration: 0.6, delay: 0.08 }}
            className="mt-6 font-display text-5xl font-bold leading-[1.02] tracking-tight text-slate-900 sm:text-6xl lg:text-7xl"
          >
            Build projects.
            <br />
            <span className="text-gradient">Prove them.</span>
          </motion.h1>
          <motion.p {...fadeUp} transition={{ duration: 0.6, delay: 0.16 }} className="mt-6 max-w-xl text-base leading-relaxed text-slate-500 sm:text-lg">
            A premium evaluation platform for college mini-projects: proposals,
            batch-correct groups, milestone tracking, rubric scoring, and AI
            review grounded in your real work.
          </motion.p>
          <motion.div {...fadeUp} transition={{ duration: 0.6, delay: 0.24 }} className="mt-8 flex flex-wrap gap-3">
            <Link to="/login" className="rounded-lg bg-blue-600 px-6 py-3 text-sm font-medium text-white shadow-[0_10px_30px_-8px_rgba(37,99,235,0.8)] hover:bg-blue-500">
              Sign in with college credentials →
            </Link>
            <Link to="/gallery" className="rounded-lg border border-slate-200 bg-slate-100 px-6 py-3 text-sm font-medium text-slate-700 hover:bg-slate-100">
              Explore past projects
            </Link>
          </motion.div>
          {stats && (
            <motion.div {...fadeUp} transition={{ duration: 0.6, delay: 0.32 }} className="mt-10 flex gap-8">
              <div>
                <p className="font-display text-3xl font-bold text-slate-900">{stats.total}</p>
                <p className="text-xs uppercase tracking-wider text-slate-500">Approved projects live</p>
              </div>
              <div>
                <p className="font-display text-3xl font-bold text-slate-900">{stats.domains}</p>
                <p className="text-xs uppercase tracking-wider text-slate-500">Domains covered</p>
              </div>
            </motion.div>
          )}
          {error && (
            <p className="mt-8 max-w-xl rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
              The live project feed is unavailable right now (the backend may not be running yet).
              Everything else on this page still works — connect the backend and the showcase below fills in automatically.
            </p>
          )}
          {loading && <p className="mt-8 text-sm text-slate-500">Loading the live project feed…</p>}
        </div>
        <motion.div
          initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.8, delay: 0.15 }}
          className="relative mx-auto w-full max-w-md"
        >
          <Suspense fallback={<div className="aspect-square w-full rounded-full bg-blue-600/20 blur-3xl" />}>
            <Orb className="aspect-square w-full" />
          </Suspense>
          <div className="glass animate-drift absolute -bottom-2 left-0 rounded-2xl px-4 py-3">
            <p className="text-xs text-slate-500">Similarity analysis</p>
            <p className="font-display text-sm font-semibold text-slate-900">Real signals, not verdicts</p>
          </div>
          <div className="glass animate-drift absolute -top-2 right-0 rounded-2xl px-4 py-3" style={{ animationDelay: "1.4s" }}>
            <p className="text-xs text-slate-500">Milestone progress</p>
            <p className="font-display text-sm font-semibold text-slate-900">Week-by-week unlocks</p>
          </div>
        </motion.div>
      </section>

      {/* Features */}
      <section className="relative z-10 mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          Everything a mini-project needs. <span className="text-gradient">Nothing it doesn't.</span>
        </h2>
        <p className="mt-3 max-w-2xl text-slate-500">
          Four roles, one workflow — designed for how departments actually run mini-projects.
        </p>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f, i) => (
            <motion.div
              key={f.title}
              initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.45, delay: i * 0.05 }}
              className="glass rounded-2xl p-5 transition hover:border-blue-300"
            >
              <h3 className="font-display text-base font-semibold text-slate-900">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-500">{f.text}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* Workflow */}
      <section className="relative z-10 mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">How evaluation flows</h2>
        <div className="mt-10 grid gap-4 md:grid-cols-4">
          {WORKFLOW.map((w) => (
            <div key={w.step} className="glass rounded-2xl p-5">
              <p className="font-display text-2xl font-bold text-blue-600">{w.step}</p>
              <h3 className="mt-3 font-display text-base font-semibold text-slate-900">{w.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{w.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Historical showcase — real data only */}
      <section className="relative z-10 mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Historical project intelligence</h2>
            <p className="mt-3 max-w-2xl text-slate-500">
              Real past-year projects from the verified archive. Students explore them, compare them,
              and get AI recommendations matched to their own skills.
            </p>
          </div>
          <Link to="/gallery" className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-700 hover:bg-slate-100">
            View all →
          </Link>
        </div>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {showcase.map((p) => (
            <Link key={p.id} to="/gallery" className="glass rounded-2xl p-5 transition hover:border-blue-300">
              <span className="inline-flex rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-xs text-cyan-700">
                {p.domain}
              </span>
              <h3 className="mt-3 font-display text-base font-semibold leading-snug text-slate-900">{p.title}</h3>
              <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-slate-500">{p.description}</p>
              {p.is_historical && <p className="mt-3 text-xs text-slate-500">Past-year archive · {p.academic_year || "—"}</p>}
            </Link>
          ))}
          {showcase.length === 0 && !loading && (
            <div className="glass col-span-full rounded-2xl p-8 text-center">
              <p className="text-sm text-slate-500">
                No approved projects are visible yet. Once the backend is connected and the historical
                archive is seeded, this section fills with real past-year projects.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* CTA */}
      <section className="relative z-10 mx-auto max-w-6xl px-4 pb-24 sm:px-6">
        <div className="glass glow-ring rounded-3xl px-8 py-12 text-center">
          <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Ready to run your mini-projects properly?
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-slate-500">
            Student accounts are created by the admin — sign in with the credentials provided
            by your college. Faculty accounts are provisioned by the admin too.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/login" className="rounded-lg bg-blue-600 px-6 py-3 text-sm font-medium text-white hover:bg-blue-500">
              Sign in
            </Link>
            <Link to="/gallery" className="rounded-lg border border-slate-200 px-6 py-3 text-sm font-medium text-slate-700 hover:bg-slate-100">
              Explore past projects
            </Link>
          </div>
        </div>
        <p className="mt-10 text-center text-xs text-slate-600">
          AI Project Evaluator · Built for institutional mini-project evaluation
        </p>
      </section>
    </div>
  );
}
