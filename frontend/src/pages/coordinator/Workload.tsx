import { get } from "../../lib/api";
import { Card, Empty, LoadingOrError, Page, tdCls, thCls, trCls, useApi } from "../../components/ui";

interface Row {
  teacher_id: number;
  name?: string | null;
  department?: string | null;
  group_count: number;
  student_count: number;
  pending_reviews: number;
  approved_projects: number;
  milestone_progress_percent: number;
}

export default function Workload() {
  const { data, loading, error, reload } = useApi(() => get<Row[]>("/coordinator/workload"), []);

  return (
    <Page title="Mentor Workload" subtitle="Live per-mentor load: groups, students, pending reviews, and milestone progress across their approved projects.">
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (data.length === 0 ? (
          <Empty title="No mentors yet" hint="Faculty accounts appear here once admins create them." />
        ) : (
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left">
                <thead>
                  <tr>
                    <th className={thCls}>Mentor</th>
                    <th className={thCls}>Department</th>
                    <th className={thCls}>Groups</th>
                    <th className={thCls}>Students</th>
                    <th className={thCls}>Pending reviews</th>
                    <th className={thCls}>Approved projects</th>
                    <th className={thCls}>Milestone progress</th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((r) => (
                    <tr key={r.teacher_id} className={trCls}>
                      <td className={tdCls}>{r.name || "—"}</td>
                      <td className={tdCls}>{r.department || "—"}</td>
                      <td className={tdCls}>{r.group_count}</td>
                      <td className={tdCls}>{r.student_count}</td>
                      <td className={tdCls}>{r.pending_reviews}</td>
                      <td className={tdCls}>{r.approved_projects}</td>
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
