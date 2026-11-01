import { useState } from "react";
import MentorGroupDetail from "../../components/MentorGroupDetail";
import { get, type Group, type Project } from "../../lib/api";
import { Badge, Btn, Card, Empty, LoadingOrError, Page, useApi } from "../../components/ui";

export default function MentorGroups() {
  const [detailGroup, setDetailGroup] = useState<Group | null>(null);
  const { data, loading, error, reload } = useApi(async () => {
    const [groups, projects] = await Promise.all([
      get<Group[]>("/groups"),
      get<Project[]>("/projects"),
    ]);
    return { groups, projects };
  }, []);

  const projectsForGroup = (g: Group, all: Project[]) => {
    const byGroup = all.filter((p) => p.group_id === g.id);
    if (byGroup.length) return byGroup;
    const ids = new Set(g.members.map((m) => m.student_id));
    return all.filter((p) => p.members.some((m) => ids.has(m.student_id)));
  };

  return (
    <Page title="Assigned Groups" subtitle="Groups assigned to you by the coordinator. You can view members, projects, progress, milestones and documents — membership and mentor assignments are managed by the coordinator, not here.">
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (data.groups.length === 0 ? (
          <Empty title="No groups assigned yet" hint="Coordinators assign mentors to groups. Once assigned, groups appear here with their members and linked projects." />
        ) : (
          <div className="grid gap-4">
            {data.groups.map((g) => {
              const linked = projectsForGroup(g, data.projects);
              return (
                <Card key={g.id} title={`${g.name} · Group #${g.id}`} subtitle={`Batch ${g.batch}${g.division ? ` · Division ${g.division}` : ""}${g.semester ? ` · ${g.semester}` : ""}${g.academic_year ? ` · ${g.academic_year}` : ""}`}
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
        ))}
      </LoadingOrError>
      {detailGroup && data && (
        <MentorGroupDetail group={detailGroup} projects={data.projects} onClose={() => setDetailGroup(null)} />
      )}
    </Page>
  );
}
