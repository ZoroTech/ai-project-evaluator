import { get } from "../../lib/api";
import { Btn, Card, Empty, LoadingOrError, Page, tdCls, thCls, trCls, useApi } from "../../components/ui";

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

function toCsv(rows: ReportRow[]): string {
  const header = ["Group", "Batch", "Division", "Status", "Members", "Mentor", "Projects", "Milestones completed", "Milestones total", "Progress %"];
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = rows.map((r) => [
    esc(r.group_name), esc(r.batch), esc(r.division || ""), esc(r.status), String(r.member_count),
    esc(r.mentor_name || ""), esc(r.projects.map((p) => `${p.title} (${p.status})`).join("; ")),
    String(r.milestones_completed), String(r.milestones_total), String(r.milestone_progress_percent),
  ].join(","));
  return [header.join(","), ...lines].join("\n");
}

export default function Reports() {
  const { data, loading, error, reload } = useApi(() => get<ReportRow[]>("/coordinator/reports"), []);

  const downloadCsv = () => {
    if (!data) return;
    const blob = new Blob([toCsv(data)], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "coordinator-group-report.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Page
      title="Reports"
      subtitle="The full group report as a table — and as a CSV download built from these exact live rows, for department records."
      actions={<Btn variant="ghost" onClick={downloadCsv} disabled={!data || data.length === 0}>Download CSV</Btn>}
    >
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (data.length === 0 ? (
          <Empty title="No groups to report on yet" />
        ) : (
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left">
                <thead>
                  <tr>
                    <th className={thCls}>Group</th>
                    <th className={thCls}>Batch</th>
                    <th className={thCls}>Status</th>
                    <th className={thCls}>Members</th>
                    <th className={thCls}>Mentor</th>
                    <th className={thCls}>Projects</th>
                    <th className={thCls}>Milestones</th>
                    <th className={thCls}>Progress</th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((r) => (
                    <tr key={r.group_id} className={trCls}>
                      <td className={tdCls}>{r.group_name}</td>
                      <td className={tdCls}>{r.batch}{r.division ? ` / ${r.division}` : ""}</td>
                      <td className={tdCls}>{r.status}</td>
                      <td className={tdCls}>{r.member_count}</td>
                      <td className={tdCls}>{r.mentor_name || "—"}</td>
                      <td className={tdCls}>{r.projects.map((p) => `${p.title} (${p.status})`).join("; ") || "—"}</td>
                      <td className={tdCls}>{r.milestones_completed}/{r.milestones_total}</td>
                      <td className={tdCls}>{r.milestone_progress_percent}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ))}
      </LoadingOrError>
    </Page>
  );
}
