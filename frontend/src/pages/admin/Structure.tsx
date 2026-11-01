import { get } from "../../lib/api";
import { Card, Empty, LoadingOrError, Page, tdCls, thCls, trCls, useApi } from "../../components/ui";

interface Overview {
  batches: { year?: string | null; branch?: string | null; division?: string | null; batch?: string | null; roster_count: number }[];
  groups_by_batch?: Record<string, Record<string, number>>;
  total_roster: number;
  total_groups: number;
}

export default function Structure() {
  const { data, loading, error, reload } = useApi(() => get<Overview>("/academic/overview"), []);

  return (
    <Page
      title="Academic Structure"
      subtitle="Years, branches, divisions and batches — derived from the real roster and group data, not a hand-maintained table that could drift. Import a roster and this page updates itself."
    >
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (data.batches.length === 0 ? (
          <Empty title="No academic structure yet" hint="Import a roster (CSV/XLSX with year, branch, division, batch columns) and the structure builds itself from that data." />
        ) : (
          <div className="flex flex-col gap-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="glass rounded-2xl p-4">
                <p className="text-xs uppercase tracking-wider text-slate-500">Roster entries</p>
                <p className="mt-1 font-display text-2xl font-bold text-slate-900">{data.total_roster}</p>
              </div>
              <div className="glass rounded-2xl p-4">
                <p className="text-xs uppercase tracking-wider text-slate-500">Groups</p>
                <p className="mt-1 font-display text-2xl font-bold text-slate-900">{data.total_groups}</p>
              </div>
            </div>
            <Card>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left">
                  <thead>
                    <tr>
                      <th className={thCls}>Year</th>
                      <th className={thCls}>Branch</th>
                      <th className={thCls}>Division</th>
                      <th className={thCls}>Batch</th>
                      <th className={thCls}>Roster count</th>
                      <th className={thCls}>Groups (by status)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.batches.map((b, i) => {
                      // Defensive: an older demo build omitted this field and
                      // the page crashed to a blank dark screen. Never again.
                      const groupsByBatch = data.groups_by_batch || {};
                      const groups = b.batch ? groupsByBatch[b.batch] || {} : {};
                      return (
                        <tr key={i} className={trCls}>
                          <td className={tdCls}>{b.year || "—"}</td>
                          <td className={tdCls}>{b.branch || "—"}</td>
                          <td className={tdCls}>{b.division || "—"}</td>
                          <td className={tdCls}>{b.batch || "—"}</td>
                          <td className={tdCls}>{b.roster_count}</td>
                          <td className={tdCls}>
                            {Object.entries(groups).map(([s, n]) => `${s}: ${n}`).join(" · ") || "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        ))}
      </LoadingOrError>
    </Page>
  );
}
