import { Link } from "react-router-dom";
import { get, type Announcement, type Group, type Notification, type Project, type Teacher } from "../../lib/api";
import { Badge, Card, Empty, LoadingOrError, Page, Stat, useApi } from "../../components/ui";
import { useAuth } from "../../lib/auth";

function fmtDate(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export default function StudentDashboard() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useApi(async () => {
    const [projects, groups, announcements, notes, teachers] = await Promise.all([
      get<Project[]>("/projects"),
      get<Group[]>("/groups/mine"),
      get<Announcement[]>("/announcements"),
      get<Notification[]>("/notifications/mine?limit=8"),
      get<Teacher[]>("/teachers").catch(() => [] as Teacher[]),
    ]);
    // The coordinator assigns one live group per student; the newest is
    // the one that matters if data ever disagrees.
    const group = groups[0] || null;
    const groupProjects = group
      ? projects.filter((p) => p.group_id === group.id || p.members.some((m) => group.members.some((gm) => gm.student_id === m.student_id)))
      : projects;
    const approved = groupProjects.find((p) => p.status === "approved") || null;
    const progress = approved
      ? await get<{ progress_percent: number }>(`/projects/${approved.id}/progress`).catch(() => ({ progress_percent: 0 }))
      : null;
    return { projects: groupProjects, group, announcements, notes, approved, progress, teachers };
  }, []);

  return (
    <Page
      title={`Welcome, ${user?.full_name || "student"}`}
      subtitle="Your group, your proposals, and what's new from the department — all live from the backend."
    >
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (
          <div className="flex flex-col gap-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Group proposals" value={String(data.projects.length)} hint="Out of a maximum of 3 per group" />
              <Stat label="Approved project" value={data.approved ? "1" : "0"} hint={data.approved ? data.approved.title : "Awaiting mentor approval"} />
              <Stat label="Unread notifications" value={String(data.notes.filter((n) => !n.is_read).length)} hint="Reviews, feedback, milestone updates" />
              <Stat label="Approved progress" value={data.progress ? `${data.progress.progress_percent}%` : "—"} hint="Milestones complete on the approved project" />
            </div>

            {data.approved && (
              <Card title="Your approved project" subtitle="This is the project your group is working on. Further proposal submissions are closed.">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-lg font-semibold text-slate-900">{data.approved.title}</p>
                    <p className="mt-1 text-sm text-slate-500">
                      {data.approved.domain} · Mentor: {data.approved.teacher_name || "—"} · {data.progress?.progress_percent ?? 0}% milestones complete
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Link to="/student/milestones" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500">Milestones →</Link>
                    <Link to="/student/uploads" className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">Documents →</Link>
                  </div>
                </div>
              </Card>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="My group" subtitle="Created by the project coordinator — students cannot change group membership or the assigned mentor.">
                {!data.group ? (
                  <Empty title="No group assigned yet" hint="The project coordinator creates groups, adds students, assigns the group leader and the mentor. Once you are added, your group appears here." />
                ) : (
                  <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-lg font-semibold text-slate-900">{data.group.name}</p>
                        <p className="text-sm text-slate-500">Group #{data.group.id}</p>
                      </div>
                      <Badge value={data.group.status} />
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                      <div><dt className="text-xs uppercase tracking-wider text-slate-500">Batch</dt><dd className="text-slate-700">{data.group.batch}</dd></div>
                      <div><dt className="text-xs uppercase tracking-wider text-slate-500">Division</dt><dd className="text-slate-700">{data.group.division || "—"}</dd></div>
                      <div><dt className="text-xs uppercase tracking-wider text-slate-500">Semester</dt><dd className="text-slate-700">{data.group.semester || "—"}</dd></div>
                      <div><dt className="text-xs uppercase tracking-wider text-slate-500">Academic year</dt><dd className="text-slate-700">{data.group.academic_year || "—"}</dd></div>
                    </dl>
                    <div>
                      <p className="mb-2 text-xs uppercase tracking-wider text-slate-500">Assigned mentor</p>
                      {(() => {
                        const mentor = data.teachers.find((t) => t.id === data.group!.mentor_id);
                        const name = data.group!.mentor_name || mentor?.user.full_name;
                        return name ? (
                          <p className="text-sm text-slate-700">
                            {name}
                            {mentor?.user.email ? <span className="text-slate-500"> · {mentor.user.email}</span> : null}
                            <span className="text-slate-500"> · Computer Engineering</span>
                          </p>
                        ) : <p className="text-sm text-amber-700">No mentor assigned yet — ask the project coordinator.</p>;
                      })()}
                    </div>
                    <div>
                      <p className="mb-2 text-xs uppercase tracking-wider text-slate-500">Members ({data.group.members.length})</p>
                      <div className="flex flex-col gap-1.5">
                        {data.group.members.map((m) => (
                          <div key={m.student_id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
                            <span className="text-sm text-slate-700">{m.student_name || `#${m.student_id}`}</span>
                            {m.is_leader && <Badge value="leader" />}
                          </div>
                        ))}
                      </div>
                      <p className="mt-2 text-xs text-slate-500">The group leader submits proposals on behalf of the whole group.</p>
                    </div>
                  </div>
                )}
              </Card>

              <Card title="Proposal overview" actions={<Link to="/student/proposal" className="text-sm text-blue-700 hover:underline">Proposal page →</Link>}>
                {data.projects.length === 0 ? (
                  <Empty title="No proposals yet" hint={data.group ? "The group leader can submit up to 3 proposals from the Proposal Submission page." : "Once you are assigned to a group, its proposals appear here."} />
                ) : (
                  <div className="flex flex-col gap-3">
                    {data.projects.map((p) => (
                      <div key={p.id} className="rounded-xl border border-slate-200 px-3 py-2.5">
                        <div className="flex items-center justify-between gap-3">
                          <p className="truncate font-medium text-slate-900">{p.title}</p>
                          <Badge value={p.status} />
                        </div>
                        <p className="mt-1 text-xs text-slate-500">Submitted {fmtDate(p.created_at)} · {p.domain}</p>
                        {p.feedback && (
                          <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-2 text-sm leading-relaxed text-slate-600">
                            <span className="font-medium text-slate-700">Mentor feedback: </span>{p.feedback}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Announcements">
                {data.announcements.length === 0 ? (
                  <p className="text-sm text-slate-500">No announcements right now.</p>
                ) : (
                  <div className="flex flex-col gap-3">
                    {data.announcements.slice(0, 5).map((a) => (
                      <div key={a.id}>
                        <p className="font-medium text-slate-900">{a.title}</p>
                        <p className="mt-0.5 text-sm leading-relaxed text-slate-500">{a.body}</p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card title="Notifications">
                {data.notes.length === 0 ? (
                  <p className="text-sm text-slate-500">No notifications yet. Proposal reviews, feedback and milestone updates appear here.</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {data.notes.map((n) => (
                      <div key={n.id} className={`rounded-lg border px-3 py-2 ${n.is_read ? "border-slate-200" : "border-blue-500/20 bg-blue-500/5"}`}>
                        <p className="text-sm font-medium text-slate-900">{n.title}</p>
                        {n.body && <p className="mt-0.5 text-sm text-slate-500">{n.body}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}
      </LoadingOrError>
    </Page>
  );
}
