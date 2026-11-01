import { useState } from "react";
import { get, put, type Teacher, type UserOut } from "../../lib/api";
import { Btn, Card, Empty, Field, Input, LoadingOrError, Page, Select, useApi, useToast } from "../../components/ui";

// There is exactly one coordinator. This page shows who it is and lets the
// admin replace them — either by promoting an existing faculty member or by
// creating a fresh coordinator account. Replacing demotes the previous
// coordinator to faculty, so their account keeps working.
export default function Coordinators() {
  const { toast } = useToast();
  const { data, loading, error, reload } = useApi(() => get<UserOut[]>("/admin/users?role=coordinator"), []);
  const { data: teachers } = useApi(() => get<Teacher[]>("/teachers"), []);
  const [promoteId, setPromoteId] = useState("");
  const [form, setForm] = useState({ full_name: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);

  const current = (data || []).find((u) => u.is_active) || null;
  const others = (data || []).filter((u) => !u.is_active);

  const set = (key: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const replace = async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      await put("/admin/coordinator", payload);
      toast("Coordinator appointed", "success");
      setForm({ full_name: "", email: "", password: "" });
      setPromoteId("");
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Appointment failed", "error");
    } finally {
      setBusy(false);
    }
  };

  const promote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoteId) return;
    replace({ user_id: Number(promoteId) });
  };

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    replace(form);
  };

  const toggleActive = async (u: UserOut) => {
    try {
      await put(`/admin/users/${u.id}/active?active=${!u.is_active}`);
      toast(`Account ${!u.is_active ? "activated" : "deactivated"}`, "success");
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Update failed", "error");
    }
  };

  return (
    <Page
      title="Coordinator"
      subtitle="There is exactly one project coordinator, and only the admin appoints them. Replacing the coordinator demotes the previous one to faculty — their account keeps working, they just lose coordinator powers."
    >
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="flex flex-col gap-6">
          <Card title="Current coordinator">
            <LoadingOrError loading={loading} error={error} onRetry={reload}>
              {current ? (
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900">{current.full_name}</h3>
                    <p className="text-xs text-slate-500">
                      {current.email} · {current.email_verified ? "Email verified" : "Email unverified"} · Active
                    </p>
                  </div>
                  <Btn variant="danger" onClick={() => toggleActive(current)}>Deactivate</Btn>
                </div>
              ) : (
                <Empty
                  title="No active coordinator"
                  hint="Appoint one below. Until then, coordinator-only work (group publishing, announcements, reports) has nobody to do it."
                />
              )}
              {others.length > 0 && (
                <div className="mt-4 flex flex-col gap-2">
                  {others.map((u) => (
                    <div key={u.id} className="flex items-center justify-between gap-2 text-sm">
                      <span className="text-slate-500">{u.full_name} ({u.email}) — deactivated</span>
                      <Btn variant="ghost" onClick={() => toggleActive(u)}>Activate</Btn>
                    </div>
                  ))}
                </div>
              )}
            </LoadingOrError>
          </Card>

          <Card title="Replace with an existing faculty member">
            <form onSubmit={promote} className="flex flex-col gap-4">
              <Field label="Faculty member">
                <Select value={promoteId} onChange={(e) => setPromoteId(e.target.value)}>
                  <option value="">Select a faculty member…</option>
                  {(teachers || []).map((t) => (
                    <option key={t.id} value={t.user.id}>{t.user.full_name} ({t.user.email})</option>
                  ))}
                </Select>
              </Field>
              <p className="text-xs text-slate-500">
                {current
                  ? `Appointing someone new demotes ${current.full_name} to faculty automatically.`
                  : "No current coordinator to demote — this simply appoints the selected person."}
              </p>
              <Btn type="submit" disabled={busy || !promoteId} className="self-start">
                {busy ? "Appointing…" : "Appoint as coordinator"}
              </Btn>
            </form>
          </Card>
        </div>

        <Card title="Or create a new coordinator account">
          <form onSubmit={create} className="flex flex-col gap-4">
            <Field label="Full name"><Input required value={form.full_name} onChange={set("full_name")} /></Field>
            <Field label="Institutional email"><Input type="email" required value={form.email} onChange={set("email")} placeholder="name@pvppcoe.ac.in" /></Field>
            <Field label="Temporary password" hint="At least 8 characters">
              <Input type="password" required minLength={8} value={form.password} onChange={set("password")} />
            </Field>
            <p className="text-xs text-slate-500">
              Creating a new coordinator also demotes the current one to faculty. Coordinators can
              never self-register — they only come from this page.
            </p>
            <Btn type="submit" disabled={busy} className="self-start">{busy ? "Creating…" : "Create & appoint coordinator"}</Btn>
          </form>
        </Card>
      </div>
      <p className="mt-6 text-sm text-slate-500">
        The coordinator broadcasts announcements, manages groups and mentors, and owns reports.
        Faculty lives under Faculty Management; student accounts are self-registered (institutional
        domain) or roster-based (Google).
      </p>
    </Page>
  );
}
