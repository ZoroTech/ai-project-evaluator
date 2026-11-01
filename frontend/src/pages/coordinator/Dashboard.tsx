import { Link } from "react-router-dom";
import { get, type Group, type Project } from "../../lib/api";
import { Badge, Card, LoadingOrError, Page, Stat, useApi } from "../../components/ui";
import { useAuth } from "../../lib/auth";

interface Overview {
  batches: { year?: string | null; branch?: string | null; division?: string | null; batch?: string | null; roster_count: number }[];
  total_roster: number;
  total_groups: number;
}

export default function CoordinatorDashboard() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useApi(async () => {
    const [overview, groups, projects] = await Promise.all([
      get<Overview>("/academic/overview"),
      get<Group[]>("/groups"),
      get<Project[]>("/projects"),
    ]);
    return { overview, groups, projects };
  }, []);

  return (
    <Page title={`Welcome, ${user?.full_name || "coordinator"}`} subtitle="Roster, groups, mentors and proposals — the coordination picture, live.">
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (
          <div className="flex flex-col gap-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Roster entries" value={String(data.overview.total_roster)} hint="Pre-approved students & faculty" />
              <Stat label="Groups" value={String(data.overview.total_groups)} hint={`${data.groups.filter((g) => g.status === "active").length} active`} />
              <Stat label="Needs review" value={String(data.groups.filter((g) => g.status === "needs_review").length)} hint="Incomplete groups awaiting you" />
              <Stat label="Proposals pending" value={String(data.projects.filter((p) => p.status === "pending").length)} hint="Across all mentors" />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Groups needing review" actions={<Link to="/coordinator/groups" className="text-sm text-blue-700 hover:underline">Manage groups →</Link>}>
                {data.groups.filter((g) => g.status === "needs_review").length === 0 ? (
                  <p className="text-sm text-slate-500">No groups awaiting review. Incomplete groups land here automatically.</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {data.groups.filter((g) => g.status === "needs_review").slice(0, 5).map((g) => (
                      <div key={g.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5">
                        <span className="font-medium text-slate-900">{g.name}</span>
                        <span className="text-sm text-slate-500">Batch {g.batch} · {g.members.length}/4 members</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card title="Batches on the roster" actions={<Link to="/coordinator/roster" className="text-sm text-blue-700 hover:underline">Full roster →</Link>}>
                {data.overview.batches.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No roster data yet. Import a CSV/XLSX roster (admin) and batches appear here automatically.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {data.overview.batches.slice(0, 6).map((b, i) => (
                      <div key={i} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5">
                        <span className="text-sm text-slate-900">
                          {b.branch || "—"}{b.year ? ` · ${b.year}` : ""}{b.division ? ` · Div ${b.division}` : ""}{b.batch ? ` · Batch ${b.batch}` : ""}
                        </span>
                        <span className="text-sm text-slate-500">{b.roster_count} students</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            <Card title="Recent proposals">
              <div className="flex flex-col gap-2">
                {data.projects.slice(0, 5).map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5">
                    <span className="min-w-0 truncate font-medium text-slate-900">{p.title}</span>
                    <Badge value={p.status} />
                  </div>
                ))}
                {data.projects.length === 0 && <p className="text-sm text-slate-500">No proposals yet.</p>}
              </div>
            </Card>
          </div>
        )}
      </LoadingOrError>
    </Page>
  );
}
