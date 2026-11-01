import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { get, put, type Announcement, type FinalEvaluation, type Milestone, type Notification, type Project } from "../../lib/api";
import { expectedByWeek, isMilestoneOverdue } from "../../lib/milestones";
import { Badge, Btn, Card, Empty, LoadingOrError, Page, useApi, useToast } from "../../components/ui";

const KIND_LABELS: Record<string, string> = {
  review: "Reviews & proposals",
  milestone: "Milestones",
  upload: "Documents",
  group: "Groups",
  project: "Projects",
  general: "General",
};

/**
 * Mentor Notifications page. Real notifications only: new proposals,
 * resubmissions, milestone updates, document uploads and coordinator
 * announcements — plus two derived sections that are labeled as derived,
 * never fabricated as notifications: upcoming deadlines (from real
 * milestone data) and pending evaluations (approved projects without a
 * submitted final evaluation). Nothing here invents a deadline or
 * evaluation reminder, because no such notification is ever emitted.
 */
export default function MentorNotifications() {
  const { toast } = useToast();
  const [kind, setKind] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const { data, loading, error, reload } = useApi(async () => {
    const [notifications, announcements, projects, finalEvals] = await Promise.all([
      get<Notification[]>("/notifications/mine?limit=200"),
      get<Announcement[]>("/announcements").catch(() => [] as Announcement[]),
      get<Project[]>("/projects"),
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
    return { notifications, announcements, projects, finalEvals, milestoneRows };
  }, []);

  const kindsInUse = useMemo(() => {
    const set = new Set(data?.notifications.map((n) => n.kind) || []);
    return [...set].sort();
  }, [data]);

  const filtered = useMemo(() => {
    if (!data) return [] as Notification[];
    return data.notifications.filter((n) =>
      (!kind || n.kind === kind) && (!unreadOnly || !n.is_read));
  }, [data, kind, unreadOnly]);

  const markRead = async (n: Notification) => {
    try {
      await put(`/notifications/${n.id}/read`, {});
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not mark as read", "error");
    }
  };

  const markAllRead = async () => {
    try {
      await put("/notifications/read-all", {});
      toast("All notifications marked as read", "success");
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not mark all as read", "error");
    }
  };

  const derived = useMemo(() => {
    if (!data) return { deadlines: [] as { project: Project; next: Milestone; nextWeek: number; overdueCount: number }[], pendingEvals: [] as Project[] };
    const deadlines = data.milestoneRows.flatMap(({ project, milestones }) => {
      const nextIndex = milestones.findIndex((m) => m.status !== "completed");
      const overdueCount = milestones.filter((m) => isMilestoneOverdue(m, milestones)).length;
      return nextIndex >= 0 ? [{ project, next: milestones[nextIndex], nextWeek: expectedByWeek(milestones, nextIndex), overdueCount }] : [];
    });
    const submittedIds = new Set(data.finalEvals.filter((e) => e.status === "submitted").map((e) => e.project_id));
    const pendingEvals = data.projects.filter((p) => p.status === "approved" && !submittedIds.has(p.id));
    return { deadlines, pendingEvals };
  }, [data]);

  const unreadCount = data?.notifications.filter((n) => !n.is_read).length || 0;

  return (
    <Page title="Notifications" subtitle="New proposals, resubmissions, milestone updates, document uploads and coordinator announcements for your assigned groups.">
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (
          <div className="flex flex-col gap-6">
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Upcoming deadlines" subtitle="Derived from your approved projects' real milestone data — not a separate reminder feed.">
                {derived.deadlines.length === 0 ? (
                  <p className="text-sm text-slate-500">No upcoming deadlines — no approved projects with pending milestones.</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {derived.deadlines.slice(0, 5).map(({ project, next, nextWeek, overdueCount }) => (
                      <div key={project.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">{project.title}</p>
                          <p className="text-xs text-slate-500">Next: {next.phase} · Expected by week {nextWeek}</p>
                        </div>
                        {overdueCount > 0 && <span className="shrink-0 rounded-full bg-red-500/15 px-2 py-0.5 text-xs text-red-700">{overdueCount} overdue</span>}
                      </div>
                    ))}
                  </div>
                )}
              </Card>
              <Card title="Pending evaluations" subtitle="Approved projects without a submitted final evaluation." actions={<Link to="/mentor/evaluations" className="text-sm text-blue-700 hover:underline">Evaluate →</Link>}>
                {derived.pendingEvals.length === 0 ? (
                  <p className="text-sm text-slate-500">Nothing pending — every approved project has a submitted final evaluation.</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {derived.pendingEvals.slice(0, 5).map((p) => (
                      <div key={p.id} className="rounded-xl border border-slate-200 px-3 py-2.5">
                        <p className="truncate text-sm font-medium text-slate-900">{p.title}</p>
                        <p className="text-xs text-slate-500">{p.domain}{p.group_id ? ` · Group #${p.group_id}` : ""}</p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            <Card title="Coordinator announcements">
              {data.announcements.length === 0 ? (
                <p className="text-sm text-slate-500">No active announcements.</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {data.announcements.map((a) => (
                    <div key={a.id} className="rounded-xl border border-slate-200 px-3 py-2.5">
                      <p className="text-sm font-medium text-slate-900">{a.title}</p>
                      <p className="mt-0.5 text-sm text-slate-500">{a.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <div>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <Btn variant={kind === "" && !unreadOnly ? "primary" : "ghost"} onClick={() => { setKind(""); setUnreadOnly(false); }}>All</Btn>
                <Btn variant={unreadOnly ? "primary" : "ghost"} onClick={() => setUnreadOnly((v) => !v)}>
                  Unread only{unreadCount > 0 ? ` (${unreadCount})` : ""}
                </Btn>
                {kindsInUse.map((k) => (
                  <Btn key={k} variant={kind === k ? "primary" : "ghost"} onClick={() => setKind(kind === k ? "" : k)}>
                    {KIND_LABELS[k] || k}
                  </Btn>
                ))}
                <span className="flex-1" />
                {unreadCount > 0 && <Btn variant="outline" onClick={markAllRead}>Mark all as read</Btn>}
              </div>
              {filtered.length === 0 ? (
                <Empty title="No notifications match" hint="New proposals, resubmissions, milestone updates and uploads for your groups appear here." />
              ) : (
                <div className="flex flex-col gap-2">
                  {filtered.map((n) => (
                    <div key={n.id} className={`rounded-xl border px-3 py-2.5 ${n.is_read ? "border-slate-200" : "border-blue-300 bg-blue-50/50"}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900">{n.title}</p>
                          {n.body && <p className="mt-0.5 text-sm text-slate-500">{n.body}</p>}
                          <p className="mt-1 text-xs text-slate-500">
                            {KIND_LABELS[n.kind] || n.kind} · {new Date(n.created_at).toLocaleDateString()}
                            {n.related_project_id ? ` · Project #${n.related_project_id}` : ""}
                          </p>
                        </div>
                        {!n.is_read && (
                          <Btn variant="outline" onClick={() => markRead(n)}>Mark as read</Btn>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </LoadingOrError>
    </Page>
  );
}
