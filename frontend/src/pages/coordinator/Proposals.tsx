import { useState } from "react";
import { get, type Project } from "../../lib/api";
import { Badge, Card, Empty, LoadingOrError, Page, Select, useApi } from "../../components/ui";

export default function CoordinatorProposals() {
  const [status, setStatus] = useState("");
  const { data, loading, error, reload } = useApi(
    () => get<Project[]>(`/projects${status ? `?status=${status}` : ""}`),
    [status],
  );

  return (
    <Page
      title="Proposal Oversight"
      subtitle="Read-only oversight of every proposal across mentors. Review decisions belong to the assigned mentor — coordinators organise groups and mentors, never topics."
    >
      <div className="mb-6 max-w-xs">
        <Select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="declined">Declined</option>
          <option value="under_review">Under review</option>
          <option value="rejected">Rejected</option>
          <option value="not_selected">Not selected</option>
        </Select>
      </div>
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (data.length === 0 ? (
          <Empty title="No proposals match" />
        ) : (
          <div className="flex flex-col gap-4">
            {data.map((p) => (
              <Card key={p.id}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900">{p.title}</h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {p.domain} · Mentor: {p.teacher_name || "—"} · Team: {p.members.map((m) => m.student_name || `#${m.student_id}`).join(", ") || "—"}
                    </p>
                  </div>
                  <Badge value={p.status} />
                </div>
                <p className="mt-3 text-sm leading-relaxed text-slate-500">{p.description}</p>
                {p.feedback && (
                  <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
                    <span className="font-medium text-slate-900">Mentor feedback: </span>{p.feedback}
                  </p>
                )}
              </Card>
            ))}
          </div>
        ))}
      </LoadingOrError>
    </Page>
  );
}
