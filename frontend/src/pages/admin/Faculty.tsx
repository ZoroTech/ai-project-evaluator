import { useState } from "react";
import { get, post, type Teacher } from "../../lib/api";
import { Btn, Card, Empty, Field, Input, LoadingOrError, Page, useApi, useToast } from "../../components/ui";

// This project serves only the Computer Engineering department, so there is
// no department field anywhere here: every faculty account is created as
// Computer Engineering, and the backend enforces the same.
export default function Faculty() {
  const { toast } = useToast();
  const { data, loading, error, reload } = useApi(() => get<Teacher[]>("/teachers"), []);
  const [form, setForm] = useState({ full_name: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);

  const set = (key: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await post("/teachers", { ...form, department: "Computer Engineering" });
      toast("Faculty account created", "success");
      setForm({ full_name: "", email: "", password: "" });
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Creation failed", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page title="Faculty Management" subtitle="Create faculty accounts directly. Every faculty member belongs to Computer Engineering — this project serves only that department. Faculty must be provisioned here before they can sign in with Google.">
      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <Card title="Create faculty account">
          <form onSubmit={create} className="flex flex-col gap-4">
            <Field label="Full name"><Input required value={form.full_name} onChange={set("full_name")} /></Field>
            <Field label="Institutional email"><Input type="email" required value={form.email} onChange={set("email")} placeholder="name@pvppcoe.ac.in" /></Field>
            <Field label="Temporary password" hint="At least 8 characters — the faculty member can reset it later">
              <Input type="password" required minLength={8} value={form.password} onChange={set("password")} />
            </Field>
            <p className="text-xs text-slate-500">Department: Computer Engineering (fixed — this project serves only the Computer department).</p>
            <Btn type="submit" disabled={busy} className="self-start">{busy ? "Creating…" : "Create faculty account"}</Btn>
          </form>
        </Card>

        <div>
          <LoadingOrError loading={loading} error={error} onRetry={reload}>
            {data && (data.length === 0 ? (
              <Empty title="No faculty accounts yet" hint="Create the first faculty account with the form, or import faculty via the roster." />
            ) : (
              <div className="flex flex-col gap-3">
                {data.map((t) => (
                  <Card key={t.id}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-base font-semibold text-slate-900">{t.user.full_name}</h3>
                        <p className="text-xs text-slate-500">{t.user.email} · {t.department || "Computer Engineering"} · {t.user.email_verified ? "Email verified" : "Email unverified"}</p>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            ))}
          </LoadingOrError>
        </div>
      </div>
    </Page>
  );
}
