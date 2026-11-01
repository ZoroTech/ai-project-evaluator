import { Link } from "react-router-dom";
import { get, type Announcement, type Group } from "../../lib/api";
import { Badge, Card, LoadingOrError, Page, Stat, useApi } from "../../components/ui";
import { useAuth } from "../../lib/auth";

interface Analytics {
  users: { total: number; students: number; teachers: number };
  projects: { total: number; by_status: Record<string, number>; historical: number };
  groups: { total: number; active: number };
  uploads: { total: number };
  evaluations: { scored_criteria: number; average_score_percent: number | null };
}

export default function AdminDashboard() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useApi(async () => {
    const [analytics, groups, announcements] = await Promise.all([
      get<Analytics>("/admin/analytics"),
      get<Group[]>("/groups"),
      get<Announcement[]>("/announcements"),
    ]);
    return { analytics, groups, announcements };
  }, []);

  return (
    <Page title={`Welcome, ${user?.full_name || "admin"}`} subtitle="System-wide picture — every number below is a live aggregate from the database.">
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (
          <div className="flex flex-col gap-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Users" value={String(data.analytics.users.total)} hint={`${data.analytics.users.students} students · ${data.analytics.users.teachers} faculty`} />
              <Stat label="Projects" value={String(data.analytics.projects.total)} hint={`${data.analytics.projects.historical} from the historical archive`} />
              <Stat label="Groups" value={String(data.analytics.groups.total)} hint={`${data.analytics.groups.active} active`} />
              <Stat label="Uploads" value={String(data.analytics.uploads.total)} hint="Versioned ZIP increments" />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Groups needing coordinator review" actions={<Link to="/coordinator/groups" className="text-sm text-blue-700 hover:underline">Manage →</Link>}>
                {data.groups.filter((g) => g.status === "needs_review").length === 0 ? (
                  <p className="text-sm text-slate-500">No groups awaiting review.</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {data.groups.filter((g) => g.status === "needs_review").slice(0, 5).map((g) => (
                      <div key={g.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5">
                        <span className="font-medium text-slate-900">{g.name}</span>
                        <span className="text-sm text-slate-500">Batch {g.batch} · {g.members.length}/4</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card title="Projects by status" actions={<Link to="/admin/analytics" className="text-sm text-blue-700 hover:underline">Full analytics →</Link>}>
                <div className="flex flex-col gap-2">
                  {Object.entries(data.analytics.projects.by_status).map(([status, count]) => (
                    <div key={status} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5">
                      <Badge value={status} />
                      <span className="font-display font-bold text-slate-900">{count}</span>
                    </div>
                  ))}
                  {Object.keys(data.analytics.projects.by_status).length === 0 && (
                    <p className="text-sm text-slate-500">No projects yet.</p>
                  )}
                </div>
              </Card>
            </div>

            <Card title="Active announcements">
              {data.announcements.length === 0 ? (
                <p className="text-sm text-slate-500">No active announcements. Create one from the Announcements page.</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {data.announcements.slice(0, 5).map((a) => (
                    <div key={a.id} className="rounded-xl border border-slate-200 px-3 py-2.5">
                      <p className="font-medium text-slate-900">{a.title}</p>
                      <p className="text-xs text-slate-500">Audience: {a.audience}{a.audience_value ? ` (${a.audience_value})` : ""}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        )}
      </LoadingOrError>
    </Page>
  );
}
