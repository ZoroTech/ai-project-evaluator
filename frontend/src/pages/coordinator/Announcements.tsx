import { useState } from "react";
import { del, get, post, type Announcement } from "../../lib/api";
import { Btn, Card, Empty, Field, Input, LoadingOrError, Page, Select, Textarea, useApi, useToast } from "../../components/ui";

export default function Announcements() {
  const { toast } = useToast();
  const { data, loading, error, reload } = useApi(() => get<Announcement[]>("/announcements"), []);
  const [form, setForm] = useState({ title: "", body: "", audience: "all", audience_value: "" });
  const [busy, setBusy] = useState(false);

  const set = (key: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.audience !== "all" && !form.audience_value.trim()) {
      toast("A scoped audience needs a value (e.g. a year, batch, or group id)", "error");
      return;
    }
    setBusy(true);
    try {
      await post("/announcements", {
        title: form.title, body: form.body, audience: form.audience,
        audience_value: form.audience !== "all" ? form.audience_value : null,
      });
      toast("Announcement published", "success");
      setForm({ title: "", body: "", audience: "all", audience_value: "" });
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Publish failed", "error");
    } finally {
      setBusy(false);
    }
  };

  const deactivate = async (id: number) => {
    try {
      await del(`/announcements/${id}`);
      toast("Announcement deactivated", "success");
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Deactivation failed", "error");
    }
  };

  return (
    <Page title="Announcements" subtitle="You are the department's broadcaster: publish notices for everyone, or scope them to a year, batch, or group. Students only see announcements for their audience. The admin does not publish — the admin's job is choosing the coordinator.">
      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <Card title="New announcement">
          <form onSubmit={create} className="flex flex-col gap-4">
            <Field label="Title"><Input required value={form.title} onChange={set("title")} /></Field>
            <Field label="Body"><Textarea required value={form.body} onChange={set("body")} /></Field>
            <Field label="Audience">
              <Select value={form.audience} onChange={set("audience")}>
                <option value="all">Everyone</option>
                <option value="year">One year (e.g. TE)</option>
                <option value="batch">One batch (e.g. B1)</option>
                <option value="group">One group (group id)</option>
              </Select>
            </Field>
            {form.audience !== "all" && (
              <Field label="Audience value" hint="Year like TE, batch like B1, or the numeric group id">
                <Input required value={form.audience_value} onChange={set("audience_value")} />
              </Field>
            )}
            <Btn type="submit" disabled={busy} className="self-start">{busy ? "Publishing…" : "Publish announcement"}</Btn>
          </form>
        </Card>

        <div>
          <LoadingOrError loading={loading} error={error} onRetry={reload}>
            {data && (data.length === 0 ? (
              <Empty title="No active announcements" hint="Published announcements appear here and on student dashboards (scoped to their audience)." />
            ) : (
              <div className="flex flex-col gap-3">
                {data.map((a) => (
                  <Card key={a.id}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-base font-semibold text-slate-900">{a.title}</h3>
                        <p className="text-xs text-slate-500">Audience: {a.audience}{a.audience_value ? ` (${a.audience_value})` : ""}</p>
                      </div>
                      <Btn variant="danger" onClick={() => deactivate(a.id)}>Deactivate</Btn>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-slate-500">{a.body}</p>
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
