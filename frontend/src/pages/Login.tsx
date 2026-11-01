import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { API_BASE, post, saveSession } from "../lib/api";
import { DEMO_MODE } from "../lib/demo/config";
import { getDemoState } from "../lib/demo/store";
import { homeForRole, useAuth } from "../lib/auth";
import { Btn, Field, Input } from "../components/ui";
import ThemeToggle from "../components/ThemeToggle";

/**
 * Login: a split composition instead of a centered card. Left: kinetic
 * headline + ambient lighting + live stats. Right: the sign-in panel with
 * one-tap role access. Animations use transform/opacity only, so the page
 * stays smooth on lower-end hardware.
 */
const DEMO_ROLES = [
  { label: "Admin", email: "admin@demo.com", blurb: "Users, faculty & analytics" },
  { label: "Coordinator", email: "coordinator@demo.com", blurb: "Groups, mentors & reports" },
  { label: "Mentor", email: "mentor@demo.com", blurb: "Reviews & evaluations" },
  { label: "Student", email: "student@demo.com", blurb: "Proposals & milestones" },
] as const;

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [demoBusy, setDemoBusy] = useState<string | null>(null);

  // Live stats for the hero (computed from the sample data store, not hardcoded).
  const demoStats = useMemo(() => {
    if (!DEMO_MODE) return null;
    const s = getDemoState();
    return {
      students: s.students.length,
      groups: s.groups.length,
      projects: s.projects.filter((p) => !p.is_historical).length,
      mentors: s.teachers.filter((t) => t.id !== 7).length,
    };
  }, []);

  useEffect(() => {
    const token = params.get("token");
    const role = params.get("role");
    const userId = params.get("user_id");
    const fullName = params.get("full_name");
    if (token && role && userId && fullName) {
      saveSession({ user_id: Number(userId), full_name: fullName, role: role as never, token });
      navigate(homeForRole(role), { replace: true });
      return;
    }
    const googleError = params.get("google_error");
    if (googleError === "domain_not_allowed") setError("Google sign-in requires your institutional email domain.");
    else if (googleError === "not_on_roster") setError("This email is not on the department's pre-approved student roster. Ask your coordinator to import it first.");
    else if (googleError === "teacher_not_provisioned") setError("Faculty accounts must be created by an admin before Google sign-in.");
    else if (googleError === "coordinator_exists") setError("A coordinator is already appointed. Ask the admin to replace the coordinator if this should change.");
    else if (googleError === "no_account") setError("No account exists for this email yet. Student accounts are created by the admin — use the credentials provided by your college.");
    else if (googleError === "account_deactivated") setError("This account has been deactivated. Contact an admin.");
    else if (googleError) setError("Google sign-in failed. Please try again or use password login.");
    if (params.get("expired") === "1") setNotice("Your session expired. Please log in again.");
    const verify = params.get("verify");
    if (verify) {
      if (DEMO_MODE) {
        setNotice("Sample accounts are already verified — sign in below.");
      } else {
        post<{ message: string }>("/auth/verify-email", { token: verify })
          .then(() => setNotice("Email verified. You can now use all features."))
          .catch((e) => setError(e instanceof Error ? e.message : "Email verification failed."));
      }
    }
  }, [params, navigate]);

  const doLogin = async (mail: string, pass: string) => {
    const session = await login(mail, pass, remember);
    navigate(homeForRole(session.role), { replace: true });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    if (!password) {
      setError("Enter your password.");
      return;
    }
    setBusy(true);
    try {
      await doLogin(email.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setBusy(false);
    }
  };

  const demoLogin = async (mail: string) => {
    setError(null);
    setDemoBusy(mail);
    try {
      await doLogin(mail, "Demo@123");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setDemoBusy(null);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-slate-50 lg:flex-row">
      {/* Ambient lighting: static gradients + one slow opacity pulse (cheap). */}
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        <div className="absolute -left-32 top-[-10%] h-[34rem] w-[34rem] rounded-full bg-blue-700/25 blur-[110px]" />
        <div className="absolute bottom-[-20%] right-[-5%] h-[28rem] w-[28rem] rounded-full bg-cyan-500/15 blur-[110px]" />
        <div className="absolute left-[45%] top-[35%] h-72 w-72 animate-pulse rounded-full bg-violet-500/10 blur-[90px] [animation-duration:6s]" />
        <div className="absolute inset-0 bg-[linear-gradient(rgba(15,23,42,0.04)_1px,transparent_1px),linear-gradient(90deg,rgba(15,23,42,0.04)_1px,transparent_1px)] bg-[size:72px_72px] [mask-image:radial-gradient(ellipse_at_top_left,black_20%,transparent_75%)]" />
      </div>

      {/* Left: cinematic hero (compact on mobile, full panel on desktop). */}
      <section className="relative z-10 flex flex-col justify-between px-6 pb-4 pt-6 sm:px-10 lg:w-[55%] lg:px-14 lg:py-12">
        <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} className="flex items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-900">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-400 font-display text-xs font-bold text-white">A</span>
            AI Project Evaluator
          </Link>
          <ThemeToggle />
        </motion.div>

        <div className="mt-8 lg:mt-0">
          <motion.p
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.1, duration: 0.5 }}
            className="text-xs font-semibold uppercase tracking-[0.3em] text-cyan-600"
          >
            Mini-project evaluation, reimagined
          </motion.p>
          <motion.h1
            initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15, duration: 0.55 }}
            className="mt-4 font-display text-4xl font-bold leading-[1.05] text-slate-900 sm:text-5xl lg:text-6xl"
          >
            Every project.
            <br />
            <span className="text-gradient">Every milestone.</span>
            <br />
            One clear view.
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.28, duration: 0.55 }}
            className="mt-5 max-w-lg text-base leading-relaxed text-slate-500"
          >
            Students propose, mentors review, coordinators orchestrate — with AI-assisted
            recommendations, similarity checks and rubric-based evaluation along the way.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4, duration: 0.55 }}
            className="mt-8 hidden gap-6 sm:flex lg:gap-10"
          >
            {demoStats ? (
              <>
                <div><p className="font-display text-2xl font-bold text-slate-900">{demoStats.students}</p><p className="text-xs text-slate-500">students</p></div>
                <div><p className="font-display text-2xl font-bold text-slate-900">{demoStats.groups}</p><p className="text-xs text-slate-500">groups</p></div>
                <div><p className="font-display text-2xl font-bold text-slate-900">{demoStats.projects}</p><p className="text-xs text-slate-500">projects</p></div>
                <div><p className="font-display text-2xl font-bold text-slate-900">{demoStats.mentors}</p><p className="text-xs text-slate-500">mentors</p></div>
              </>
            ) : (
              <>
                <div><p className="font-display text-2xl font-bold text-slate-900">4</p><p className="text-xs text-slate-500">roles, one platform</p></div>
                <div><p className="font-display text-2xl font-bold text-slate-900">6</p><p className="text-xs text-slate-500">milestone phases</p></div>
                <div><p className="font-display text-2xl font-bold text-slate-900">6</p><p className="text-xs text-slate-500">rubric criteria</p></div>
              </>
            )}
          </motion.div>
        </div>

        <motion.p
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5, duration: 0.5 }}
          className="mt-8 hidden text-xs text-slate-600 lg:block"
        >
          Proposals · Groups · Milestones · Evaluations · Viva preparation
        </motion.p>
      </section>

      {/* Right: sign-in panel — a side panel, not a centered card. */}
      <motion.aside
        initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2, duration: 0.55 }}
        className="relative z-10 flex flex-1 items-start justify-center px-6 pb-10 pt-2 sm:px-10 lg:items-center lg:border-l lg:border-slate-200 lg:bg-white lg:px-12 lg:backdrop-blur-sm"
      >
        <div className="w-full max-w-md">
          <h2 className="font-display text-2xl font-bold text-slate-900">Sign in</h2>
          <p className="mt-1 text-sm text-slate-500">
            {DEMO_MODE
              ? "Sign in with a sample account below."
              : "Log in with your institutional account."}
          </p>

          {notice && <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-700">{notice}</p>}
          {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>}

          <form onSubmit={submit} className="mt-6 flex flex-col gap-4" noValidate>
            <Field label="Email">
              <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={DEMO_MODE ? "you@demo.com" : "you@pvppcoe.ac.in"} />
            </Field>
            <Field label="Password">
              <div className="relative">
                <Input
                  type={showPassword ? "text" : "password"} autoComplete="current-password"
                  value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••"
                  className="pr-16"
                />
                <button
                  type="button" onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-blue-600 hover:text-slate-900"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </Field>
            <div className="flex items-center justify-between text-sm">
              <label className="flex cursor-pointer items-center gap-2 text-slate-600">
                <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-4 w-4 accent-blue-500" />
                Remember me
              </label>
              <Link to="/forgot-password" className="text-blue-600 hover:underline">Forgot password?</Link>
            </div>
            <Btn
              type="submit" disabled={busy}
              className="group mt-1 w-full justify-center bg-gradient-to-r from-blue-700 via-blue-600 to-cyan-500 py-3 text-base font-semibold shadow-[0_8px_30px_rgba(37,99,235,0.45)] transition-transform hover:scale-[1.01] active:scale-[0.99]"
            >
              {busy ? "Signing you in…" : (<>Sign in <span className="transition-transform group-hover:translate-x-1">→</span></>)}
            </Btn>
          </form>

          {DEMO_MODE ? (
            <div className="mt-8">
              <div className="flex items-center gap-3 text-xs text-slate-500">
                <span className="h-px flex-1 bg-slate-200" />
                <span className="font-medium uppercase tracking-wider">Quick sign-in</span>
                <span className="h-px flex-1 bg-slate-200" />
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                {DEMO_ROLES.map((r) => (
                  <button
                    key={r.email} type="button" onClick={() => demoLogin(r.email)}
                    disabled={demoBusy !== null}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-left transition-colors hover:border-cyan-400/60 hover:bg-cyan-50 disabled:opacity-50"
                  >
                    <span className="block text-sm font-semibold text-slate-900">
                      {demoBusy === r.email ? "Signing in…" : r.label}
                    </span>
                    <span className="mt-0.5 block text-xs text-slate-500">{r.blurb}</span>
                    <span className="mt-1 block truncate text-[11px] text-cyan-600/80">{r.email}</span>
                  </button>
                ))}
              </div>
              <p className="mt-3 text-center text-xs leading-relaxed text-slate-500">
                Quick sign-in for each role — sample accounts for evaluation.
              </p>
            </div>
          ) : (
            <div className="mt-8">
              <div className="flex items-center gap-3 text-xs text-slate-500">
                <span className="h-px flex-1 bg-slate-200" /> or <span className="h-px flex-1 bg-slate-200" />
              </div>
              <a
                href={`${API_BASE}/auth/google/login`}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-900 hover:bg-slate-200"
              >
                Continue with Google
              </a>
              <p className="mt-3 text-center text-xs leading-relaxed text-slate-500">
                Google sign-in works for existing accounts. Student accounts are created by the
                admin — use the credentials provided by your college.
              </p>
            </div>
          )}

          <div className="mt-6 flex items-center justify-between text-sm">
            <Link to="/" className="text-slate-500 hover:text-slate-900">← Back to home</Link>
            <span className="text-slate-500">No account? Your admin creates it — ask your college for credentials.</span>
          </div>
        </div>
      </motion.aside>
    </div>
  );
}
