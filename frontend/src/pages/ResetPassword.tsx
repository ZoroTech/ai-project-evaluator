import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { post } from "../lib/api";
import { Btn, Field, Input } from "../components/ui";
import ThemeToggle from "../components/ThemeToggle";

export default function ResetPassword() {
  const [params] = useSearchParams();
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const token = params.get("token") || "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await post("/auth/reset-password", { token, new_password: password });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reset failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="absolute right-4 top-4"><ThemeToggle /></div>
      <div className="glass-deep w-full max-w-md rounded-2xl p-7 shadow-2xl">
        <h1 className="font-display text-2xl font-bold text-slate-900">Reset password</h1>
        {!token && (
          <p className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-700">
            This page needs a reset link. Use the link from your reset email, or request a new one.
          </p>
        )}
        {done ? (
          <div className="mt-6">
            <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700">
              Password updated. You can now log in with your new password.
            </p>
            <Link to="/login" className="mt-4 inline-block text-sm text-blue-700 hover:underline">Go to login →</Link>
          </div>
        ) : token ? (
          <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
            {error && <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-700">{error}</p>}
            <Field label="New password" hint="At least 8 characters">
              <Input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            </Field>
            <Btn type="submit" disabled={busy} className="w-full py-2.5">
              {busy ? "Updating…" : "Update password"}
            </Btn>
          </form>
        ) : (
          <Link to="/forgot-password" className="mt-4 inline-block text-sm text-blue-700 hover:underline">Request a new reset link →</Link>
        )}
      </div>
    </div>
  );
}
