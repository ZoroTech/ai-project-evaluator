import { useState } from "react";
import { Link } from "react-router-dom";
import MentorGroupDetail from "../../components/MentorGroupDetail";
import { get, type Group, type Milestone, type Notification, type Project } from "../../lib/api";
import { isMilestoneOverdue } from "../../lib/milestones";
import { Badge, Card, LoadingOrError, Page, Stat, useApi } from "../../components/ui";
import { useAuth } from "../../lib/auth";

export default function MentorDashboard() {
  const { user } = useAuth();
  const [detailGroup, setDetailGroup] = useState<Group | null>(null);
  const { data, loading, error, reload } = useApi(async () => {
    const [projects, groups, notifications] = await Promise.all([
      get<Project[]>("/projects"),
      get<Group[]>("/groups"),
      get<Notification[]>("/notifications/mine?limit=8"),
    ]);
    const approved = projects.filter((p) => p.status === "approved");
    const milestoneRows = await Promise.all(approved.map(async (p) => {
      try {
        const ms = await get<Milestone[]>(`/projects/${p.id}/milestones`);
        return { project: p, milestones: ms };
      } catch {
        return { project: p, milestones: [] as Milestone[] };
      }
    }));
    return { projects, groups, notifications, milestoneRows };
  }, []);

  const groupOf = (d: NonNullable<typeof data>, p: Project) =>
    d.groups.find((g) => g.id === p.group_id) ??
    d.groups.find((g) => g.members.some((gm) => p.members.some((pm) => pm.student_id === gm.student_id)));

  return (
    <Page title={`Welcome, ${user?.full_name || "mentor"}`} subtitle="Your assigned groups, proposals and project progress.">
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (() => {
          const studentIds = new Set(data.groups.flatMap((g) => g.members.map((m) => m.student_id)));
          const reviewed = [...data.projects].filter((p) => p.reviewed_at).sort((a, b) => (b.reviewed_at || "").localeCompare(a.reviewed_at || "")).slice(0, 5);
          const upcoming = data.milestoneRows.flatMap(({ project, milestones }) => {
            const next = milestones.find((m) => m.status !== "completed");
            const overdue = milestones.filter((m) => isMilestoneOverdue(m, milestones));
            return next ? [{ project, next, overdueCount: overdue.length }] : [];
          });
          const groupProposal = (g: Group) => {
            const ps = data.projects.filter((p) => p.group_id === g.id || p.members.some((pm) => g.members.some((gm) => gm.student_id === pm.student_id)));
            return ps.find((p) => p.status === "approved") ?? ps.sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
          };
          return (
            <div className="flex flex-col gap-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                <Stat label="Assigned groups" value={String(data.groups.length)} />
                <Stat label="Assigned students" value={String(studentIds.size)} />
                <Stat label="Pending proposals" value={String(data.projects.filter((p) => p.status === "pending").length)} hint="Awaiting your decision" />
                <Stat label="Under review" value={String(data.projects.filter((p) => p.status === "under_review").length)} />
                <Stat label="Approved projects" value={String(data.projects.filter((p) => p.status === "approved").length)} />
                <Stat label="Declined / rejected" value={String(data.projects.filter((p) => p.status === "declined" || p.status === "rejected").length)} />
              </div>

              <Card title="Assigned groups" actions={<Link to="/mentor/groups" className="text-sm text-blue-700 hover:underline">All groups →</Link>}>
                {data.groups.length === 0 ? (
                  <p className="text-sm text-slate-500">No groups assigned yet. Coordinators assign mentors to groups.</p>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {data.groups.map((g) => {
                      const proposal = groupProposal(g);
                      const leader = g.members.find((m) => m.is_leader);
                      return (
                        <button key={g.id} type="button" onClick={() => setDetailGroup(g)} className="rounded-xl border border-slate-200 px-4 py-3 text-left hover:bg-slate-50">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-medium text-slate-900">{g.name} <span className="text-xs text-slate-500">· Group #{g.id}</span></p>
                            <Badge value={g.status} />
                          </div>
                          <p className="mt-1 text-sm text-slate-500">Leader: {leader?.student_name || "—"} · {g.members.length} members · Batch {g.batch}{g.division ? ` · Division ${g.division}` : ""}</p>
                          {proposal && (
                            <p className="mt-1 text-sm text-slate-500">
                              {proposal.domain} · <Badge value={proposal.status} /> · Submitted {new Date(proposal.created_at).toLocaleDateString()}
                            </p>
                          )}
                          <p className="mt-1 text-xs text-blue-700">View details →</p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </Card>

              <div className="grid gap-4 lg:grid-cols-2">
                <Card title="Recent notifications">
                  {data.notifications.length === 0 ? (
                    <p className="text-sm text-slate-500">No notifications yet. New submissions, resubmissions, milestone updates and uploads appear here.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {data.notifications.slice(0, 6).map((n) => (
                        <div key={n.id} className="rounded-xl border border-slate-200 px-3 py-2.5">
                          <p className="text-sm font-medium text-slate-900">{n.title}</p>
                          {n.body && <p className="mt-0.5 text-sm text-slate-500">{n.body}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
                <Card title="Recent activity">
                  {reviewed.length === 0 ? (
                    <p className="text-sm text-slate-500">No reviews yet. Proposals you approve, decline or reject show up here.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {reviewed.map((p) => (
                        <div key={p.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-slate-900">{p.title}</p>
                            <p className="text-xs text-slate-500">{groupOf(data, p)?.name || ""} · {p.reviewed_at ? new Date(p.reviewed_at).toLocaleDateString() : ""}</p>
                          </div>
                          <Badge value={p.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>

              <Card title="Upcoming milestones — approved projects" actions={<Link to="/mentor/milestones" className="text-sm text-blue-700 hover:underline">Milestone reviews →</Link>}>
                {upcoming.length === 0 ? (
                  <p className="text-sm text-slate-500">No approved projects with pending milestones.</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {upcoming.map(({ project, next, overdueCount }) => (
                      <div key={project.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">{project.title}</p>
                          <p className="text-xs text-slate-500">Next: {next.phase} · Unlocks week {next.unlocks_at_week} · {next.status.replace("_", " ")}</p>
                        </div>
                        {overdueCount > 0 && <span className="shrink-0 rounded-full bg-red-500/15 px-2 py-0.5 text-xs text-red-700">{overdueCount} overdue</span>}
                      </div>
                    ))}
                  </div>
                )}
              </Card>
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
