import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import MentorGroupDetail from "../../components/MentorGroupDetail";
import { get, type FinalEvaluation, type Group, type Milestone, type Notification, type Project } from "../../lib/api";
import { isMilestoneOverdue } from "../../lib/milestones";
import { availableYears, yearLabelWithCode, yearOfGroup, yearOfProject } from "../../lib/years";
import { Badge, Card, LoadingOrError, Page, Stat, useApi } from "../../components/ui";
import { useAuth } from "../../lib/auth";

/**
 * Mentor dashboard: every number comes from the mentor's own assigned
 * groups and proposals — nothing hardcoded. Year cards are dynamic: only
 * years the mentor actually has groups in, and each card navigates to
 * Assigned Groups with that year selected. A group's year of study is
 * derived from its members (groups carry no year column); the academic
 * session (e.g. "2026-2027") is a different field and is never used as a
 * year filter. Mixed-year groups appear in totals and under All Years,
 * but in no single year card.
 */
export default function MentorDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [detailGroup, setDetailGroup] = useState<Group | null>(null);
  const { data, loading, error, reload } = useApi(async () => {
    const [projects, groups, notifications, finalEvals] = await Promise.all([
      get<Project[]>("/projects"),
      get<Group[]>("/groups"),
      get<Notification[]>("/notifications/mine?limit=8"),
      get<FinalEvaluation[]>("/projects/final-evaluations").catch(() => [] as FinalEvaluation[]),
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
    return { projects, groups, notifications, finalEvals, milestoneRows };
  }, []);

  const groupOf = (d: NonNullable<typeof data>, p: Project) =>
    d.groups.find((g) => g.id === p.group_id) ??
    d.groups.find((g) => g.members.some((gm) => p.members.some((pm) => pm.student_id === gm.student_id)));

  return (
    <Page title={`Welcome, ${user?.full_name || "mentor"}`} subtitle="Your assigned groups, proposals and project progress.">
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (() => {
          const studentIds = new Set(data.groups.flatMap((g) => g.members.map((m) => m.student_id)));
          const approved = data.projects.filter((p) => p.status === "approved");
          const submittedEvalIds = new Set(data.finalEvals.filter((e) => e.status === "submitted").map((e) => e.project_id));
          const milestonesAll = data.milestoneRows.flatMap((r) => r.milestones);
          const pendingMilestones = milestonesAll.filter((m) => m.status !== "completed").length;
          const completedMilestones = milestonesAll.filter((m) => m.status === "completed").length;
          const activeProjects = data.milestoneRows.filter(({ milestones }) =>
            milestones.length === 0 || milestones.some((m) => m.status !== "completed")).length;
          const pendingFinalEvals = approved.filter((p) => !submittedEvalIds.has(p.id)).length;

          const years = availableYears(data.groups);
          const mixedGroups = data.groups.filter((g) => yearOfGroup(g) === null && g.members.length > 0);
          const yearCards = years.map((y) => {
            const yGroups = data.groups.filter((g) => yearOfGroup(g) === y);
            const yStudentIds = new Set(yGroups.flatMap((g) => g.members.map((m) => m.student_id)));
            const yPending = data.projects.filter((p) =>
              (p.status === "pending" || p.status === "under_review") && yearOfProject(p) === y).length;
            const yActive = data.milestoneRows.filter(({ project, milestones }) =>
              project.status === "approved" && yearOfProject(project) === y &&
              (milestones.length === 0 || milestones.some((m) => m.status !== "completed"))).length;
            return { year: y, groups: yGroups.length, students: yStudentIds.size, pending: yPending, active: yActive };
          });

          const recentProposals = [...data.projects]
            .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5);

          const milestonesByProject = new Map(data.milestoneRows.map((r) => [r.project.id, r.milestones]));
          const attention: { group: Group; reason: string }[] = data.groups.map((g) => {
            const ps = data.projects.filter((p) => p.group_id === g.id);
            const pendingCount = ps.filter((p) => p.status === "pending" || p.status === "under_review").length;
            const approvedForGroup = ps.find((p) => p.status === "approved");
            const groupMilestones = approvedForGroup ? milestonesByProject.get(approvedForGroup.id) || [] : [];
            const overdueCount = groupMilestones.filter((m) => isMilestoneOverdue(m, groupMilestones)).length;
            if (pendingCount > 0) return { group: g, reason: `${pendingCount} proposal${pendingCount > 1 ? "s" : ""} awaiting your decision` };
            if (overdueCount > 0) return { group: g, reason: `${overdueCount} overdue milestone${overdueCount > 1 ? "s" : ""}` };
            if (ps.length === 0) return { group: g, reason: "No proposal submitted yet" };
            return null;
          }).filter((x): x is { group: Group; reason: string } => x !== null);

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
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Stat label="Assigned groups" value={String(data.groups.length)} />
                <Stat label="Assigned students" value={String(studentIds.size)} />
                <Stat label="Pending proposal reviews" value={String(data.projects.filter((p) => p.status === "pending" || p.status === "under_review").length)} hint="Awaiting your decision" />
                <Stat label="Approved projects" value={String(approved.length)} />
                <Stat label="Active projects" value={String(activeProjects)} hint="Approved, work still in progress" />
                <Stat label="Pending milestones" value={String(pendingMilestones)} />
                <Stat label="Completed milestones" value={String(completedMilestones)} />
                <Stat label="Pending final evaluations" value={String(pendingFinalEvals)} hint="Approved, not yet submitted" />
              </div>

              {yearCards.length > 0 && (
                <Card title="By year of study">
                  <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
                    {yearCards.map((c) => (
                      <button key={c.year} type="button" onClick={() => navigate(`/mentor/groups?year=${c.year}`)}
                        className="rounded-xl border border-slate-200 px-4 py-3 text-left hover:bg-slate-50">
                        <p className="font-medium text-slate-900">{yearLabelWithCode(c.year)}</p>
                        <p className="mt-1 text-sm text-slate-500">{c.groups} groups · {c.students} students</p>
                        <p className="text-sm text-slate-500">{c.pending} pending proposals · {c.active} active projects</p>
                        <p className="mt-1 text-xs text-blue-700">View groups →</p>
                      </button>
                    ))}
                  </div>
                  {mixedGroups.length > 0 && (
                    <p className="mt-3 text-xs text-slate-500">
                      {mixedGroups.length} group{mixedGroups.length > 1 ? "s span" : " spans"} multiple years of study and
                      appear in the totals and under All Years, but in no single year card.
                    </p>
                  )}
                </Card>
              )}

              <Card title="Assigned groups" actions={<Link to="/mentor/groups" className="text-sm text-blue-700 hover:underline">All groups →</Link>}>
                {data.groups.length === 0 ? (
                  <p className="text-sm text-slate-500">No groups assigned yet. Coordinators assign mentors to groups.</p>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {data.groups.map((g) => {
                      const proposal = groupProposal(g);
                      const leader = g.members.find((m) => m.is_leader);
                      const gy = yearOfGroup(g);
                      return (
                        <button key={g.id} type="button" onClick={() => setDetailGroup(g)} className="rounded-xl border border-slate-200 px-4 py-3 text-left hover:bg-slate-50">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-medium text-slate-900">{g.name} <span className="text-xs text-slate-500">· Group #{g.id}</span></p>
                            <Badge value={g.status} />
                          </div>
                          <p className="mt-1 text-sm text-slate-500">Leader: {leader?.student_name || "—"} · {g.members.length} members · Batch {g.batch}{g.division ? ` · Division ${g.division}` : ""}{gy ? ` · ${yearLabelWithCode(gy)}` : ""}</p>
                          {proposal ? (
                            <p className="mt-1 text-sm text-slate-500">
                              {proposal.domain} · <Badge value={proposal.status} /> · Submitted {new Date(proposal.created_at).toLocaleDateString()}
                            </p>
                          ) : (
                            <p className="mt-1 text-sm text-amber-700">Awaiting project approval</p>
                          )}
                          <p className="mt-1 text-xs text-blue-700">View details →</p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </Card>

              <div className="grid gap-4 lg:grid-cols-2">
                <Card title="Recently submitted proposals" actions={<Link to="/mentor/proposals" className="text-sm text-blue-700 hover:underline">All proposals →</Link>}>
                  {recentProposals.length === 0 ? (
                    <p className="text-sm text-slate-500">No proposals yet from your groups.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {recentProposals.map((p) => (
                        <div key={p.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-slate-900">{p.title}</p>
                            <p className="text-xs text-slate-500">{groupOf(data, p)?.name || ""} · {p.domain} · {new Date(p.created_at).toLocaleDateString()}</p>
                          </div>
                          <Badge value={p.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
                <Card title="Groups requiring attention">
                  {attention.length === 0 ? (
                    <p className="text-sm text-slate-500">Nothing needs your attention right now — no pending proposals, overdue milestones, or groups without a proposal.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {attention.map(({ group, reason }) => (
                        <button key={group.id} type="button" onClick={() => setDetailGroup(group)}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-left hover:bg-slate-50">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-slate-900">{group.name} <span className="text-xs text-slate-500">· Group #{group.id}</span></p>
                            <p className="text-xs text-slate-500">{reason}</p>
                          </div>
                          <span className="shrink-0 text-xs text-blue-700">View →</span>
                        </button>
                      ))}
                    </div>
                  )}
                </Card>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <Card title="Recent notifications" actions={<Link to="/mentor/notifications" className="text-sm text-blue-700 hover:underline">All notifications →</Link>}>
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
