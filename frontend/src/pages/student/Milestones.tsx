import { useState } from "react";
import { get, put, type Milestone, type Project } from "../../lib/api";
import { Badge, Btn, Card, Empty, Field, LoadingOrError, Page, Select, Textarea, useApi, useToast } from "../../components/ui";

// No project picker here on purpose: a student submits up to 3 proposals, the
// mentor approves one and rejects the rest, and milestones belong to that
// one selected project. If no proposal is approved yet, this page says so.
export default function Milestones() {
  const { toast } = useToast();
  const { data: projects } = useApi(() => get<Project[]>("/projects"), []);
  const approved = (projects || []).find((p) => p.status === "approved") || null;
  const { data, loading, error, reload } = useApi(
    () => (approved ? get<Milestone[]>(`/projects/${approved.id}/milestones`) : Promise.resolve([] as Milestone[])),
    [approved?.id],
  );
  const [edits, setEdits] = useState<Record<number, { status: string; notes: string }>>({});

  const save = async (m: Milestone) => {
    const edit = edits[m.id] || { status: m.status, notes: m.notes || "" };
    try {
      await put(`/projects/${approved!.id}/milestones/${m.id}`, edit);
      toast(`"${m.phase}" updated`, "success");
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Update failed", "error");
    }
  };

  return (
    <Page
      title="Milestones & Tasks"
      subtitle="Six phases unlock week by week across the semester. A phase can't be updated before its unlock week — that's the academic calendar, not a bug."
    >
      {!approved ? (
        <Empty
          title="No approved project yet"
          hint="Milestones belong to your one selected project. They appear here once your mentor approves one of your proposals and rejects the rest."
        />
      ) : (
        <>
          <p className="mb-6 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
            Working on: <strong className="text-slate-900">{approved.title}</strong>
            {" · "}{approved.domain}
          </p>
          <LoadingOrError loading={loading} error={error} onRetry={reload}>
            {data && (data.length === 0 ? (
              <Empty title="No milestones yet" hint="Milestones appear once your project is approved by your mentor." />
            ) : (
              <div className="flex flex-col gap-3">
                {data.map((m) => {
                  const locked = (m.current_week ?? 1) < (m.unlocks_at_week ?? 1);
                  const edit = edits[m.id] || { status: m.status, notes: m.notes || "" };
                  return (
                    <Card key={m.id}>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="font-display text-base font-semibold text-slate-900">{m.phase}</h3>
                          <p className="text-xs text-slate-500">
                            Unlocks week {m.unlocks_at_week} · Current week {m.current_week}
                            {locked && " · Locked until its unlock week"}
                          </p>
                        </div>
                        <Badge value={m.status} />
                      </div>
                      <div className="mt-4 grid gap-3 sm:grid-cols-[220px_1fr_auto] sm:items-end">
                        <Field label="Status">
                          <Select
                            disabled={locked}
                            value={edit.status}
                            onChange={(e) => setEdits((x) => ({ ...x, [m.id]: { ...edit, status: e.target.value } }))}
                          >
                            <option value="not_started">Not started</option>
                            <option value="in_progress">In progress</option>
                            <option value="completed">Completed</option>
                          </Select>
                        </Field>
                        <Field label="Notes">
                          <Textarea
                            disabled={locked}
                            value={edit.notes}
                            onChange={(e) => setEdits((x) => ({ ...x, [m.id]: { ...edit, notes: e.target.value } }))}
                            className="min-h-[44px]"
                          />
                        </Field>
                        <Btn disabled={locked} onClick={() => save(m)}>Save</Btn>
                      </div>
                    </Card>
                  );
                })}
              </div>
            ))}
          </LoadingOrError>
        </>
      )}
    </Page>
  );
}
