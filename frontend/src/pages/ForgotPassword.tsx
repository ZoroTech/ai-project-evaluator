import { useState } from "react";
import { Link } from "react-router-dom";
import { post } from "../lib/api";
import { Btn, Field, Input } from "../components/ui";
import ThemeToggle from "../components/ThemeToggle";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await post("/auth/forgot-password", { email });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="absolute right-4 top-4"><ThemeToggle /></div>
      <div className="glass-deep w-full max-w-md rounded-2xl p-7 shadow-2xl">
        <Link to="/login" className="text-sm text-slate-500 hover:text-slate-900">← Back to login</Link>
        <h1 className="mt-4 font-display text-2xl font-bold text-slate-900">Forgot password</h1>
        <p className="mt-1 text-sm text-slate-500">
          Enter your email and we'll send a reset link if the account exists.
        </p>
        {done ? (
          <p className="mt-6 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700">
            If that email is registered, a password reset link has been sent. The link is valid for 30 minutes.
          </p>
        ) : (
          <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
            {error && <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-700">{error}</p>}
            <Field label="Email">
              <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@pvppcoe.ac.in" />
            </Field>
            <Btn type="submit" disabled={busy} className="w-full py-2.5">
              {busy ? "Sending…" : "Send reset link"}
            </Btn>
          </form>
        )}
      </div>
    </div>
  );
}
