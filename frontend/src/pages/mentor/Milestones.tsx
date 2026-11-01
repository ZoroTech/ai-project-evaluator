import { useState } from "react";
import GroupSelect from "../../components/GroupSelect";
import { get, post, put, type Group, type Milestone, type Project } from "../../lib/api";
import { expectedByWeek, isMilestoneOverdue } from "../../lib/milestones";
import { yearFilterOptions } from "../../lib/years";
import { Badge, Btn, Card, Empty, Field, Input, LoadingOrError, Page, Select, Textarea, useApi, useToast } from "../../components/ui";

/**
 * Milestones & Tasks, group-oriented: the mentor picks a Group Number and
 * the page auto-loads that group's approved project (title + description),
 * its milestones, statuses and deadlines. Mentors review progress, give
 * feedback notes, and can add custom milestones/tasks — subject to the
 * same access rule as before (assigned groups only). A group without an
 * approved project plainly cannot have milestones managed yet.
 */
export default function MentorMilestones() {
  const { toast } = useToast();
  const [group, setGroup] = useState<Group | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [year, setYear] = useState("");
  const { data: groupsData } = useApi(() => get<Group[]>("/groups"), []);
  const { data, loading, error, reload } = useApi(
    () => (project ? get<Milestone[]>(`/projects/${project.id}/milestones`) : Promise.resolve([] as Milestone[])),
    [project?.id],
  );
  const [edits, setEdits] = useState<Record<number, { status: string; notes: string }>>({});
  const [newPhase, setNewPhase] = useState("");
  const [newNotes, setNewNotes] = useState("");
  const [adding, setAdding] = useState(false);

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

  const addMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!project || !newPhase.trim()) return;
    setAdding(true);
    try {
      await post(`/projects/${project.id}/milestones`, { phase: newPhase.trim(), notes: newNotes.trim() || null });
      toast(`Milestone "${newPhase.trim()}" added`, "success");
      setNewPhase("");
      setNewNotes("");
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not add milestone", "error");
    } finally {
      setAdding(false);
    }
  };

  return (
    <Page
      title="Milestones & Tasks"
      subtitle="Review a group's progress, phase by phase: confirm or correct each milestone's status and leave feedback notes for the students. Your updates feed the project's progress percentage, and unlike students you are not bound by the week lock — you can update any phase at any time. A milestone is flagged Overdue when it is still incomplete after the week the next phase unlocked."
    >
      <div className="mb-6 grid max-w-3xl gap-3 sm:grid-cols-2">
        <Field label="Year of study">
          <Select value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="">All years</option>
            {groupsData && yearFilterOptions(groupsData).filter((o) => o.value !== "ALL").map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Select>
        </Field>
        <GroupSelect
          value={group?.id ?? null}
          year={year || null}
          onChange={(g, approved) => { setGroup(g); setProject(approved); setEdits({}); }}
        />
      </div>
      {!group ? (
        <Empty title="Select a group" hint="Pick a group number above. Its approved project loads automatically." />
      ) : !project ? (
        <Empty
          title="Milestones cannot yet be managed for this group"
          hint="This group has no approved project yet. Milestones appear once a proposal is approved — approval creates the six phases, and you can add custom tasks after that."
        />
      ) : (
        <>
          <Card title={project.title} subtitle={project.description}>
            <p className="text-sm text-slate-500">
              Group #{group.id} — {group.name} · {project.domain}
              {project.reviewed_at ? ` · Approved ${new Date(project.reviewed_at).toLocaleDateString()}` : ""}
            </p>
          </Card>
          <div className="mt-4">
            <LoadingOrError loading={loading} error={error} onRetry={reload}>
              {data && (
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
                  <Card title="Add a custom milestone or task" subtitle="For work the six seeded phases don't cover. It appears at the end of the plan.">
                    <form onSubmit={addMilestone} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                      <Field label="Phase / task name">
                        <Input value={newPhase} onChange={(e) => setNewPhase(e.target.value)} placeholder="e.g. Final demo rehearsal" required />
                      </Field>
                      <Field label="Notes (optional)">
                        <Input value={newNotes} onChange={(e) => setNewNotes(e.target.value)} placeholder="What should be delivered?" />
                      </Field>
                      <Btn type="submit" disabled={adding || !newPhase.trim()}>{adding ? "Adding…" : "Add milestone"}</Btn>
                    </form>
                  </Card>
                </div>
              )}
            </LoadingOrError>
          </div>
        </>
      )}
    </Page>
  );
}
