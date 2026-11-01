import { useState } from "react";
import ProjectSelect from "../../components/ProjectSelect";
import { get, put, type Milestone, type Project } from "../../lib/api";
import { expectedByWeek, isMilestoneOverdue } from "../../lib/milestones";
import { Badge, Btn, Card, Empty, Field, LoadingOrError, Page, Select, Textarea, useApi, useToast } from "../../components/ui";

export default function MentorMilestones() {
  const { toast } = useToast();
  const [project, setProject] = useState<Project | null>(null);
  const { data, loading, error, reload } = useApi(
    () => (project ? get<Milestone[]>(`/projects/${project.id}/milestones`) : Promise.resolve([] as Milestone[])),
    [project?.id],
  );
  const [edits, setEdits] = useState<Record<number, { status: string; notes: string }>>({});

  const save = async (m: Milestone) => {
    const edit = edits[m.id] || { status: m.status, notes: m.notes || "" };
    try {
      await put(`/projects/${project!.id}/milestones/${m.id}`, edit);
      toast(`"${m.phase}" updated`, "success");
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Update failed", "error");
    }
  };

  return (
    <Page
      title="Milestone Reviews"
      subtitle="Review a group's progress, phase by phase: confirm or correct each milestone's status and leave feedback notes for the students. Your updates feed the project's progress percentage, and unlike students you are not bound by the week lock — you can update any phase at any time. A milestone is flagged Overdue when it is still incomplete after the week the next phase unlocked."
    >
      <div className="mb-6 max-w-xl">
        <ProjectSelect value={project?.id ?? null} onChange={(p) => { setProject(p); setEdits({}); }} />
      </div>
      {!project ? (
        <Empty title="Select one of your projects" hint="Milestones exist once a project is approved." />
      ) : (
        <LoadingOrError loading={loading} error={error} onRetry={reload}>
          {data && (data.length === 0 ? (
            <Empty title="No milestones yet" hint="Approve the proposal first — approval creates the six phases." />
          ) : (
            <div className="flex flex-col gap-3">
              {data.map((m) => {
                const edit = edits[m.id] || { status: m.status, notes: m.notes || "" };
                const overdue = isMilestoneOverdue(m, data);
                return (
                  <Card key={m.id}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-display text-base font-semibold text-slate-900">{m.phase}</h3>
                        <p className="text-xs text-slate-500">Unlocks week {m.unlocks_at_week} · Expected by week {expectedByWeek(data, data.findIndex((x) => x.id === m.id))} · Current week {m.current_week}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        {overdue && <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-xs text-red-700">Overdue</span>}
                        <Badge value={m.status} />
                      </div>
                    </div>
                    <div className="mt-4 grid gap-3 sm:grid-cols-[220px_1fr_auto] sm:items-end">
                      <Field label="Status">
                        <Select value={edit.status} onChange={(e) => setEdits((x) => ({ ...x, [m.id]: { ...edit, status: e.target.value } }))}>
                          <option value="not_started">Not started</option>
                          <option value="in_progress">In progress</option>
                          <option value="completed">Completed</option>
                        </Select>
                      </Field>
                      <Field label="Notes / feedback">
                        <Textarea value={edit.notes} onChange={(e) => setEdits((x) => ({ ...x, [m.id]: { ...edit, notes: e.target.value } }))} className="min-h-[44px]" />
                      </Field>
                      <Btn onClick={() => save(m)}>Save</Btn>
                    </div>
                  </Card>
                );
              })}
            </div>
          ))}
        </LoadingOrError>
      )}
    </Page>
  );
}
