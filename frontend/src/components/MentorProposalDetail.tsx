import { get, type Group, type Project, type ProposalReview, type SimilarProject } from "../lib/api";
import { yearLabelWithCode, yearOfGroup, yearOfProject } from "../lib/years";
import { Badge, Btn, LoadingOrError, Modal, useApi } from "./ui";

/**
 * Full mentor proposal detail, in the redesign's sections:
 * (A) Proposal Information — title, domain, full description, plus the
 *     optional problem / solution / technologies / outcomes the student
 *     supplied (older proposals simply don't have them).
 * (B) Group Information — group number, year of study, leader, all
 *     members, assigned mentor.
 * (C) AI Similarity Analysis — TOP 4 most similar HISTORICAL projects,
 *     ranked, with year, domain, score and description. Advisory only:
 *     similarity never rejects a proposal; the mentor decides. Scores are
 *     real engine output, never invented — fewer than 4 show when fewer
 *     exist.
 * (D) Mentor Feedback — current feedback plus the preserved review
 *     history (resubmission clears the row but not the history).
 * (E) Decisions — via the shared ReviewModal (approve / decline / reject
 *     / under review). Terminal proposals cannot be re-reviewed.
 */
export default function MentorProposalDetail({ project, group, onClose, onReview }: {
  project: Project;
  group?: Group;
  onClose: () => void;
  onReview: () => void;
}) {
  const { data: similar, loading, error, reload } = useApi(
    () => get<SimilarProject[]>(`/projects/${project.id}/similar?limit=4&historical_only=true`),
    [project.id],
  );
  const { data: reviews } = useApi(
    () => get<ProposalReview[]>(`/projects/${project.id}/reviews`),
    [project.id],
  );
  const leader = project.members.find((m) => m.is_leader);
  const year = yearOfGroup(group) || yearOfProject(project);
  const terminal = ["approved", "rejected", "not_selected"].includes(project.status);
  const topScore = similar && similar.length > 0 ? similar[0].description_similarity : null;

  const detailFields: { label: string; value: string | null | undefined }[] = [
    { label: "Problem statement", value: project.problem_statement },
    { label: "Proposed solution", value: project.proposed_solution },
    { label: "Technologies", value: project.technologies },
    { label: "Expected outcomes", value: project.expected_outcomes },
  ];

  return (
    <Modal title={project.title} onClose={onClose}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge value={project.status} />
          <span className="text-sm text-slate-500">{project.domain}</span>
          <span className="text-sm text-slate-500">Submitted {new Date(project.created_at).toLocaleDateString()}</span>
        </div>

        {/* (A) Proposal Information */}
        <section>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">Proposal information</h3>
          <p className="text-sm leading-relaxed text-slate-600">{project.description}</p>
          <div className="mt-3 flex flex-col gap-3">
            {detailFields.filter((f) => f.value).map((f) => (
              <div key={f.label}>
                <p className="text-xs font-medium text-slate-500">{f.label}</p>
                <p className="text-sm leading-relaxed text-slate-700">{f.value}</p>
              </div>
            ))}
          </div>
        </section>

        {/* (B) Group Information */}
        <section>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">Group information</h3>
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <p><span className="text-slate-500">Group: </span><span className="text-slate-900">{group ? `Group #${group.id} — ${group.name}` : project.team_name || "—"}</span></p>
            <p><span className="text-slate-500">Year of study: </span><span className="text-slate-900">{year ? yearLabelWithCode(year) : (project.members.length ? "Mixed years" : "—")}</span></p>
            <p><span className="text-slate-500">Leader: </span><span className="text-slate-900">{leader?.student_name || "—"}</span></p>
            <p><span className="text-slate-500">Assigned mentor: </span><span className="text-slate-900">{group?.mentor_name || project.teacher_name || "—"}</span></p>
            <p className="sm:col-span-2"><span className="text-slate-500">Members: </span><span className="text-slate-900">{project.members.map((m) => m.student_name || `#${m.student_id}`).join(", ") || "—"}</span></p>
          </div>
        </section>

        {/* (C) AI Similarity Analysis */}
        <section>
          <h3 className="mb-1 text-xs font-medium uppercase tracking-wider text-slate-500">AI similarity analysis</h3>
          <p className="mb-3 text-xs leading-relaxed text-slate-500">
            Advisory only — similarity never rejects a proposal. The mentor decides, using
            these matches as a signal to investigate, never as a verdict.
          </p>
          <LoadingOrError loading={loading} error={error} onRetry={reload}>
            {similar && (similar.length === 0 ? (
              <p className="text-sm text-slate-500">No similar approved historical projects found — this topic looks original against the archive.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {topScore !== null && (
                  <p className="text-sm text-slate-700">
                    Highest match: <span className="font-semibold text-blue-700">{topScore.toFixed(1)}%</span>
                    {topScore >= 70 && " — high similarity. Ask how this proposal differs from the existing project before deciding."}
                  </p>
                )}
                {similar.map((s, i) => (
                  <div key={s.project_id} className="rounded-xl border border-slate-200 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-slate-900">#{i + 1} {s.title}</p>
                      <span className="shrink-0 text-sm font-medium text-blue-700">{s.description_similarity.toFixed(1)}%</span>
                    </div>
                    <p className="text-xs text-slate-500">{s.domain}{s.academic_year ? ` · ${s.academic_year}` : ""}</p>
                    {s.description && <p className="mt-1 text-sm leading-relaxed text-slate-600">{s.description}</p>}
                  </div>
                ))}
              </div>
            ))}
          </LoadingOrError>
        </section>

        {/* (D) Mentor Feedback */}
        <section>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">Mentor feedback</h3>
          {project.feedback ? (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
              <span className="font-medium text-slate-900">Latest: </span>{project.feedback}
            </p>
          ) : (
            <p className="text-sm text-slate-500">No feedback yet.</p>
          )}
          {reviews && reviews.length > 1 && (
            <div className="mt-2 flex flex-col gap-1">
              {reviews.map((r) => (
                <p key={r.id} className="text-xs text-slate-500">
                  {new Date(r.created_at).toLocaleDateString()} — {r.status}
                  {r.reviewer_name ? ` by ${r.reviewer_name}` : ""}: {r.feedback || "—"}
                </p>
              ))}
            </div>
          )}
        </section>

        {/* (E) Decisions */}
        <div className="flex flex-wrap gap-2">
          {terminal ? (
            <p className="text-sm text-slate-500">
              This proposal is {project.status.replace("_", " ")} and cannot be re-reviewed.
              {project.status === "approved" && " Its milestones, documents and final evaluation are managed from their pages."}
            </p>
          ) : (
            <Btn onClick={onReview}>{project.status === "pending" ? "Review proposal" : "Update review"}</Btn>
          )}
          <Btn variant="outline" onClick={onClose}>Close</Btn>
        </div>
      </div>
    </Modal>
  );
}
