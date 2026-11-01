import { get } from "../../lib/api";
import { Card, LoadingOrError, Page, useApi } from "../../components/ui";

interface Analytics {
  users: { total: number; students: number; teachers: number };
  projects: { total: number; by_status: Record<string, number>; by_domain: Record<string, number>; historical: number };
  groups: { total: number; active: number };
  uploads: { total: number };
  evaluations: { scored_criteria: number; average_score_percent: number | null };
}

function Bars({ data }: { data: Record<string, number> }) {
  const max = Math.max(1, ...Object.values(data));
  return (
    <div className="flex flex-col gap-2.5">
      {Object.entries(data).sort((a, b) => b[1] - a[1]).map(([label, value]) => (
        <div key={label}>
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-600">{label}</span>
            <span className="font-display font-bold text-slate-900">{value}</span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-cyan-400" style={{ width: `${(value / max) * 100}%` }} />
          </div>
        </div>
      ))}
      {Object.keys(data).length === 0 && <p className="text-sm text-slate-500">No data yet.</p>}
    </div>
  );
}

export default function Analytics() {
  const { data, loading, error, reload } = useApi(() => get<Analytics>("/admin/analytics"), []);

  return (
    <Page title="Analytics" subtitle="Department analytics computed live from the database — no sample data, no estimates.">
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (
          <div className="flex flex-col gap-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="glass rounded-2xl p-4">
                <p className="text-xs uppercase tracking-wider text-slate-500">Users</p>
                <p className="mt-1 font-display text-2xl font-bold text-slate-900">{data.users.total}</p>
                <p className="text-xs text-slate-500">{data.users.students} students · {data.users.teachers} faculty</p>
              </div>
              <div className="glass rounded-2xl p-4">
                <p className="text-xs uppercase tracking-wider text-slate-500">Projects</p>
                <p className="mt-1 font-display text-2xl font-bold text-slate-900">{data.projects.total}</p>
                <p className="text-xs text-slate-500">{data.projects.historical} from the historical archive</p>
              </div>
              <div className="glass rounded-2xl p-4">
                <p className="text-xs uppercase tracking-wider text-slate-500">Groups</p>
                <p className="mt-1 font-display text-2xl font-bold text-slate-900">{data.groups.total}</p>
                <p className="text-xs text-slate-500">{data.groups.active} active</p>
              </div>
              <div className="glass rounded-2xl p-4">
                <p className="text-xs uppercase tracking-wider text-slate-500">Evaluation average</p>
                <p className="mt-1 font-display text-2xl font-bold text-slate-900">
                  {data.evaluations.average_score_percent === null ? "—" : `${data.evaluations.average_score_percent}%`}
                </p>
                <p className="text-xs text-slate-500">{data.evaluations.scored_criteria} criteria scored</p>
              </div>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Projects by domain"><Bars data={data.projects.by_domain} /></Card>
              <Card title="Projects by status"><Bars data={data.projects.by_status} /></Card>
            </div>
            <Card title="Uploads">
              <p className="text-sm text-slate-600">
                <strong className="text-slate-900">{data.uploads.total}</strong> versioned ZIP increments uploaded so far.
              </p>
            </Card>
          </div>
        )}
      </LoadingOrError>
    </Page>
  );
}
