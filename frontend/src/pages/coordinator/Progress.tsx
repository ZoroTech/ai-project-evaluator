import { get } from "../../lib/api";
import { Badge, Card, Empty, LoadingOrError, Page, useApi } from "../../components/ui";

interface ReportRow {
  group_id: number;
  group_name: string;
  batch: string;
  division?: string | null;
  status: string;
  member_count: number;
  mentor_name?: string | null;
  projects: { id: number; title: string; status: string }[];
  milestone_progress_percent: number;
  milestones_completed: number;
  milestones_total: number;
}

export default function Progress() {
  const { data, loading, error, reload } = useApi(() => get<ReportRow[]>("/coordinator/reports"), []);

  return (
    <Page title="Progress Monitoring" subtitle="Every group at a glance: membership, mentor, linked project statuses, and milestone completion — all computed from live data.">
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (data.length === 0 ? (
          <Empty title="No groups yet" hint="Groups appear here once coordinators generate or create them." />
        ) : (
          <div className="grid gap-4">
            {data.map((r) => (
              <Card key={r.group_id} title={r.group_name} subtitle={`Batch ${r.batch}${r.division ? ` · Division ${r.division}` : ""} · Mentor: ${r.mentor_name || "Unassigned"}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge value={r.status} />
                  <span className="text-sm text-slate-500">{r.member_count} member{r.member_count === 1 ? "" : "s"}</span>
                  <span className="text-sm text-slate-500">
                    Milestones: {r.milestones_completed}/{r.milestones_total} ({r.milestone_progress_percent}%)
                  </span>
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-blue-500" style={{ width: `${r.milestone_progress_percent}%` }} />
                </div>
                {r.projects.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {r.projects.map((p) => (
                      <span key={p.id} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600">
                        {p.title} <Badge value={p.status} />
                      </span>
                    ))}
                  </div>
                )}
              </Card>
            ))}
          </div>
        ))}
      </LoadingOrError>
    </Page>
  );
}
