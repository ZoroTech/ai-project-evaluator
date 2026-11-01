import { useState } from "react";
import { get, post, type Group, type Teacher } from "../../lib/api";
import { Badge, Btn, Card, Field, Input, Page, Select, useApi, useToast } from "../../components/ui";

export default function Generate() {
  const { toast } = useToast();
  const { data: teachers } = useApi(() => get<Teacher[]>("/teachers"), []);
  const [form, setForm] = useState({ name: "", batch: "", division: "", academic_year: "", mentor_id: "" });
  const [created, setCreated] = useState<Group[] | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (key: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.batch.trim()) { toast("A batch is required — groups are formed within one batch", "error"); return; }
    setBusy(true);
    try {
      const groups = await post<Group[]>("/groups/generate", {
        name: form.name || undefined,
        batch: form.batch,
        division: form.division || undefined,
        academic_year: form.academic_year || undefined,
        mentor_id: form.mentor_id ? Number(form.mentor_id) : undefined,
      });
      setCreated(groups);
      const incomplete = groups.filter((g) => g.status === "needs_review").length;
      toast(
        `Created ${groups.length} group${groups.length === 1 ? "" : "s"}${incomplete ? ` — ${incomplete} incomplete, awaiting your review` : ""}`,
        "success",
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : "Generation failed", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page
      title="Group Generation"
      subtitle="Auto-generate groups of exactly four from the ungrouped students of one batch. Leftovers that can't fill a group of four become a needs-review group — never a group of five, never a mixed batch."
    >
      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <Card title="Generate groups">
          <form onSubmit={submit} className="flex flex-col gap-4">
            <Field label="Group name prefix" hint="Groups are numbered automatically, e.g. 'Batch B1 — Group 1'">
              <Input value={form.name} onChange={set("name")} placeholder="Optional prefix" />
            </Field>
            <Field label="Batch (required)">
              <Input required value={form.batch} onChange={set("batch")} placeholder="e.g. B1" />
            </Field>
            <Field label="Division (optional)"><Input value={form.division} onChange={set("division")} placeholder="e.g. A" /></Field>
            <Field label="Academic year (optional)"><Input value={form.academic_year} onChange={set("academic_year")} placeholder="e.g. 2026-2027" /></Field>
            <Field label="Assign mentor to all generated groups (optional)">
              <Select value={form.mentor_id} onChange={set("mentor_id")}>
                <option value="">No mentor yet</option>
                {(teachers || []).map((t) => (
                  <option key={t.id} value={t.id}>{t.user.full_name}{t.department ? ` · ${t.department}` : ""}</option>
                ))}
              </Select>
            </Field>
            <Btn type="submit" disabled={busy} className="self-start">
              {busy ? "Generating…" : "Generate groups"}
            </Btn>
            <p className="text-xs text-slate-500">
              Students already in a live group are skipped automatically. Generation only considers
              students whose profile batch matches — keep profile batches accurate.
            </p>
          </form>
        </Card>

        <div>
          {created === null ? (
            <Card title="What you'll get">
              <p className="text-sm leading-relaxed text-slate-500">
                After generation, every created group appears here with its status. Full groups are
                drafts you can publish; incomplete ones stay in review until you approve an exception
                on the Group Management page.
              </p>
            </Card>
          ) : (
            <div className="flex flex-col gap-3">
              {created.map((g) => (
                <Card key={g.id} title={g.name} subtitle={`Batch ${g.batch}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge value={g.status} />
                    <span className="text-sm text-slate-500">{g.members.length} member{g.members.length === 1 ? "" : "s"}</span>
                  </div>
                  <p className="mt-2 text-sm text-slate-500">
                    {g.members.map((m) => m.student_name || `#${m.student_id}`).join(", ")}
                  </p>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    </Page>
  );
}
