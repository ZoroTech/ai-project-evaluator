import { get, type Group, type Project, type SimilarProject } from "../lib/api";
import { Badge, Btn, LoadingOrError, Modal, useApi } from "./ui";

/** Full proposal detail for a mentor: group, leader, members, domain, dates,
 * feedback, similarity against the archive, and the review action. The
 * review itself reuses the shared ReviewModal, so the backend's approval
 * exclusivity and group-lock logic are the only path to a decision. */
export default function MentorProposalDetail({ project, group, onClose, onReview }: {
  project: Project;
  group?: Group;
  onClose: () => void;
  onReview: () => void;
}) {
  const { data, loading, error, reload } = useApi(
    () => get<SimilarProject[]>(`/projects/${project.id}/similar?limit=5`),
    [project.id],
  );
  const leader = project.members.find((m) => m.is_leader);

  return (
    <Modal title={project.title} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge value={project.status} />
          <span className="text-sm text-slate-500">{project.domain}</span>
        </div>
        <p className="text-sm leading-relaxed text-slate-500">{project.description}</p>
        <div className="grid gap-2 text-sm sm:grid-cols-2">
          <p><span className="text-slate-500">Group: </span><span className="text-slate-900">{group?.name || "—"}</span></p>
          <p><span className="text-slate-500">Leader: </span><span className="text-slate-900">{leader?.student_name || "—"}</span></p>
          <p><span className="text-slate-500">Submitted: </span><span className="text-slate-900">{new Date(project.created_at).toLocaleDateString()}</span></p>
          <p><span className="text-slate-500">Members: </span><span className="text-slate-900">{project.members.map((m) => m.student_name || `#${m.student_id}`).join(", ") || "—"}</span></p>
        </div>
        {project.feedback && (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
            <span className="font-medium text-slate-900">Feedback: </span>{project.feedback}
          </p>
        )}
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">
            Similarity to approved projects{project.similarity_score > 0 ? ` — stored score ${project.similarity_score.toFixed(1)}%` : ""}
          </p>
          <LoadingOrError loading={loading} error={error} onRetry={reload}>
            {data && (data.length === 0 ? (
              <p className="text-sm text-slate-500">No similar approved projects found. A score is a signal to investigate, never a verdict.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {data.map((s) => (
                  <div key={s.project_id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-slate-900">{s.title}</p>
                      <p className="text-xs text-slate-500">{s.domain}</p>
                    </div>
                    <span className="shrink-0 text-sm font-medium text-blue-700">{s.description_similarity.toFixed(1)}%</span>
                  </div>
                ))}
              </div>
            ))}
          </LoadingOrError>
        </div>
        <div className="flex gap-2">
          <Btn onClick={onReview}>{project.status === "pending" ? "Review proposal" : "Update review"}</Btn>
          <Btn variant="outline" onClick={onClose}>Close</Btn>
        </div>
      </div>
    </Modal>
  );
}
