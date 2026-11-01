import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import MentorGroupDetail from "../../components/MentorGroupDetail";
import { get, type Group, type Milestone, type Project } from "../../lib/api";
import { expectedByWeek, milestoneProgress } from "../../lib/milestones";
import { yearFilterOptions, yearLabelWithCode, yearOfGroup } from "../../lib/years";
import { Badge, Btn, Card, Empty, Field, Input, LoadingOrError, Page, Select, useApi } from "../../components/ui";

/**
 * Assigned Groups, keeping the card design and View Details the mentor
 * already knows. New: All Years + per-year filters (year of study, derived
 * from members — never the academic session), search by group number or
 * student name, and richer cards: approved project title and status,
 * milestone progress, and the next deadline (the earliest incomplete
 * milestone's expected-by week). Groups without an approved project say
 * so plainly instead of showing an empty progress bar.
 */
export default function MentorGroups() {
  const [detailGroup, setDetailGroup] = useState<Group | null>(null);
  const [params, setParams] = useSearchParams();
  const yearParam = params.get("year");
  const [search, setSearch] = useState("");
  const { data, loading, error, reload } = useApi(async () => {
    const [groups, projects] = await Promise.all([
      get<Group[]>("/groups"),
      get<Project[]>("/projects"),
    ]);
    const approved = projects.filter((p) => p.status === "approved");
    const milestoneRows = await Promise.all(approved.map(async (p) => {
      try {
        const ms = await get<Milestone[]>(`/projects/${p.id}/milestones`);
        return { projectId: p.id, milestones: ms };
      } catch {
        return { projectId: p.id, milestones: [] as Milestone[] };
      }
    }));
    return { groups, projects, milestonesByProject: new Map(milestoneRows.map((r) => [r.projectId, r.milestones])) };
  }, []);

  const projectsForGroup = (g: Group, all: Project[]) => {
    const byGroup = all.filter((p) => p.group_id === g.id);
    if (byGroup.length) return byGroup;
    const ids = new Set(g.members.map((m) => m.student_id));
    return all.filter((p) => p.members.some((m) => ids.has(m.student_id)));
  };

  const setYear = (year: string) => {
    const next = new URLSearchParams(params);
    if (year === "ALL") next.delete("year");
    else next.set("year", year);
    setParams(next, { replace: true });
  };

  return (
    <Page title="Assigned Groups" subtitle="Groups assigned to you by the coordinator. You can view members, projects, progress, milestones and documents — membership and mentor assignments are managed by the coordinator, not here.">
      {data && data.groups.length > 0 && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <Field label="Year of study">
            <Select value={yearParam || "ALL"} onChange={(e) => setYear(e.target.value)}>
              {yearFilterOptions(data.groups).map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </Select>
          </Field>
          <Field label="Search by group number or student name">
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. 3, or Aarav" />
          </Field>
        </div>
      )}
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (() => {
          const q = search.trim().toLowerCase();
          const filtered = data.groups.filter((g) => {
            if (yearParam && yearOfGroup(g) !== yearParam) return false;
            if (!q) return true;
            if (String(g.id).includes(q) || g.name.toLowerCase().includes(q)) return true;
            return g.members.some((m) => (m.student_name || "").toLowerCase().includes(q));
          });
          if (data.groups.length === 0) {
            return <Empty title="No groups assigned yet" hint="Coordinators assign mentors to groups. Once assigned, groups appear here with their members and linked projects." />;
          }
          if (filtered.length === 0) {
            return <Empty title="No groups match" hint="Try a different year or search term." />;
          }
          return (
            <div className="grid gap-4">
              {filtered.map((g) => {
                const linked = projectsForGroup(g, data.projects);
                const approved = linked.find((p) => p.status === "approved") ?? null;
                const milestones = approved ? data.milestonesByProject.get(approved.id) || [] : [];
                const progress = approved ? milestoneProgress(milestones) : null;
                const nextIncomplete = milestones.find((m) => m.status !== "completed");
                const nextDeadline = nextIncomplete
                  ? `Week ${expectedByWeek(milestones, milestones.indexOf(nextIncomplete))} — ${nextIncomplete.phase}`
                  : null;
                const gy = yearOfGroup(g);
                return (
                  <Card key={g.id} title={`${g.name} · Group #${g.id}`} subtitle={`Batch ${g.batch}${g.division ? ` · Division ${g.division}` : ""}${g.semester ? ` · ${g.semester}` : ""}${gy ? ` · ${yearLabelWithCode(gy)}` : ""}${g.academic_year ? ` · Session ${g.academic_year}` : ""}`}
                    actions={<Btn variant="outline" onClick={() => setDetailGroup(g)}>View details</Btn>}>
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <Badge value={g.status} />
                      <span className="text-sm text-slate-500">{g.members.length} member{g.members.length === 1 ? "" : "s"}</span>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {g.members.map((m) => (
                        <div key={m.student_id} className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5">
                          <span className="text-sm text-slate-900">{m.student_name || `Student #${m.student_id}`}</span>
                          {m.is_leader && <span className="rounded-full bg-blue-500/15 px-2 py-0.5 text-xs text-blue-700">Leader</span>}
                        </div>
                      ))}
                    </div>
                    {approved ? (
                      <div className="mt-3">
                        <p className="text-sm text-slate-700">
                          Approved project: <span className="font-medium text-slate-900">{approved.title}</span> · <Badge value={approved.status} />
                        </p>
                        <p className="mt-1 text-sm text-slate-500">
                          Milestone progress: {progress}%{nextDeadline ? ` · Next deadline: ${nextDeadline}` : " · All milestones complete"}
                        </p>
                        <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full rounded-full bg-blue-500" style={{ width: `${progress}%` }} />
                        </div>
                      </div>
                    ) : (
                      <p className="mt-3 text-sm text-amber-700">Awaiting project approval — no approved project yet for this group.</p>
                    )}
                    {linked.length > 0 && (
                      <div className="mt-3">
                        <p className="mb-1.5 text-xs font-medium uppercase tracking-wider text-slate-500">Linked projects</p>
                        <div className="flex flex-wrap gap-2">
                          {linked.map((p) => (
                            <span key={p.id} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600">
                              {p.title} <Badge value={p.status} />
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          );
        })()}
      </LoadingOrError>
      {detailGroup && data && (
        <MentorGroupDetail group={detailGroup} projects={data.projects} onClose={() => setDetailGroup(null)} />
      )}
    </Page>
  );
}
