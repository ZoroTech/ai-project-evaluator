import { useState } from "react";
import ReviewModal from "../../components/ReviewModal";
import { get, type Project } from "../../lib/api";
import { Badge, Btn, Card, Empty, LoadingOrError, Page, useApi } from "../../components/ui";

export default function MentorFeedback() {
  const [reviewing, setReviewing] = useState<Project | null>(null);
  const { data, loading, error, reload } = useApi(() => get<Project[]>("/projects"), []);

  const reviewed = (data || []).filter((p) => p.feedback);
  const withComments = (data || []).filter((p) => p.status === "approved");

  return (
    <Page title="Student Feedback" subtitle="Every piece of feedback you've given — review feedback on proposals, plus a shortcut to update it. Evaluation comments live on the Evaluations page.">
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (reviewed.length === 0 ? (
          <Empty title="No feedback given yet" hint="Feedback you write during proposal reviews appears here, so students and you can both find it later." />
        ) : (
          <div className="flex flex-col gap-4">
            {reviewed.map((p) => (
              <Card key={p.id}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900">{p.title}</h3>
                    <p className="text-xs text-slate-500">
                      {p.domain} · Team: {p.members.map((m) => m.student_name || `#${m.student_id}`).join(", ") || "—"}
                    </p>
                  </div>
                  <Badge value={p.status} />
                </div>
                <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm leading-relaxed text-slate-600">
                  {p.feedback}
                </p>
                <div className="mt-3">
                  <Btn variant="ghost" onClick={() => setReviewing(p)}>Update feedback</Btn>
                </div>
              </Card>
            ))}
          </div>
        ))}
      </LoadingOrError>
      {data && withComments.length > 0 && (
        <p className="mt-6 text-sm text-slate-500">
          {withComments.length} approved project{withComments.length === 1 ? "" : "s"} — rubric comments for those live under Project Evaluations.
        </p>
      )}
      {reviewing && (
        <ReviewModal project={reviewing} onClose={() => setReviewing(null)} onDone={() => { setReviewing(null); reload(); }} />
      )}
    </Page>
  );
}
