import { useState } from "react";
import { get, type Group, type Milestone, type Project, type Upload } from "../lib/api";
import { downloadUpload } from "../lib/download";
import { isMilestoneOverdue, milestoneProgress } from "../lib/milestones";
import { yearLabelWithCode, yearOfGroup } from "../lib/years";
import { Badge, Btn, Empty, LoadingOrError, Modal, useApi, useToast } from "./ui";

/** Read-only detail view of one mentor-assigned group: members, academic
 * info, proposal history, progress, milestones and uploaded documents.
 * Teachers can view everything here but cannot change membership, leaders
 * or mentor assignments — those controls live in the coordinator UI. */
export default function MentorGroupDetail({ group, projects, onClose }: {
  group: Group;
  projects: Project[];
  onClose: () => void;
}) {
  const { toast } = useToast();
  const linked = projects.filter((p) => p.group_id === group.id || p.members.some((m) => group.members.some((gm) => gm.student_id === m.student_id)));
  const [selectedId, setSelectedId] = useState<number | null>(linked.find((p) => p.status === "approved")?.id ?? linked[0]?.id ?? null);
  const selected = linked.find((p) => p.id === selectedId) ?? null;
  const { data, loading, error, reload } = useApi(async () => {
    if (!selected) return { milestones: [] as Milestone[], uploads: [] as Upload[] };
    const [milestones, uploads] = await Promise.all([
      get<Milestone[]>(`/projects/${selected.id}/milestones`),
      get<Upload[]>(`/projects/${selected.id}/uploads`),
    ]);
    return { milestones, uploads };
  }, [selected?.id]);

  const leader = group.members.find((m) => m.is_leader);
  const groupYear = yearOfGroup(group);
  const approved = linked.find((p) => p.status === "approved") ?? null;

  return (
    <Modal title={`${group.name} — Group #${group.id}`} onClose={onClose}>
      <div className="flex flex-col gap-5">
        <div className="grid gap-2 text-sm sm:grid-cols-2">
          <p><span className="text-slate-500">Status: </span><Badge value={group.status} /></p>
          <p><span className="text-slate-500">Batch: </span><span className="text-slate-900">{group.batch}</span></p>
          <p><span className="text-slate-500">Division: </span><span className="text-slate-900">{group.division || "—"}</span></p>
          <p><span className="text-slate-500">Semester: </span><span className="text-slate-900">{group.semester || "—"}</span></p>
          {/* Year of study (derived from members) is NOT the academic session. */}
          <p><span className="text-slate-500">Year of study: </span><span className="text-slate-900">{groupYear ? yearLabelWithCode(groupYear) : (group.members.length ? "Mixed years" : "—")}</span></p>
          <p><span className="text-slate-500">Academic session: </span><span className="text-slate-900">{group.academic_year || "—"}</span></p>
          <p><span className="text-slate-500">Leader: </span><span className="text-slate-900">{leader?.student_name || "—"}</span></p>
          <p><span className="text-slate-500">Mentor: </span><span className="text-slate-900">{group.mentor_name || "—"}</span></p>
        </div>

        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">Members ({group.members.length})</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {group.members.map((m) => (
              <div key={m.student_id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm text-slate-900">{m.student_name || `Student #${m.student_id}`}</p>
                  <p className="text-xs text-slate-500">
                    {[m.roll_number, m.student_year ? yearLabelWithCode(m.student_year) : null, m.branch, m.division ? `Division ${m.division}` : null].filter(Boolean).join(" · ") || "—"}
                  </p>
                </div>
                {m.is_leader && <Badge value="leader" />}
              </div>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">Project information</p>
          {approved ? (
            <div className="rounded-xl border border-slate-200 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-900">{approved.title}</span>
                <Badge value={approved.status} />
              </div>
              <p className="mt-0.5 text-xs text-slate-500">{approved.domain}{approved.reviewed_at ? ` · Approved ${new Date(approved.reviewed_at).toLocaleDateString()}` : ""}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{approved.description}</p>
              {approved.feedback && <p className="mt-1.5 text-sm text-slate-500">Mentor feedback: {approved.feedback}</p>}
            </div>
          ) : (
            <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Awaiting project approval — this group has no approved project yet, so milestones,
              documents and final evaluation cannot be managed for it.
            </p>
          )}
        </div>

        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">Proposal history</p>
          {linked.length === 0 ? (
            <Empty title="No proposals yet" hint="This group has not submitted a proposal." />
          ) : (
            <div className="flex flex-col gap-2">
              {linked.map((p) => (
                <button key={p.id} type="button" onClick={() => setSelectedId(p.id)}
                  className={`rounded-xl border px-3 py-2.5 text-left hover:bg-slate-50 ${selectedId === p.id ? "border-blue-500/50" : "border-slate-200"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900">{p.title}</span>
                    <Badge value={p.status} />
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">{p.domain} · Submitted {new Date(p.created_at).toLocaleDateString()}</p>
                  {p.feedback && <p className="mt-1.5 text-sm text-slate-500">Feedback: {p.feedback}</p>}
                </button>
              ))}
            </div>
          )}
        </div>

        {selected && (
          <LoadingOrError loading={loading} error={error} onRetry={reload}>
            {data && (
              <div className="flex flex-col gap-4">
                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">
                    Progress — {selected.title} ({milestoneProgress(data.milestones)}%)
                  </p>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-blue-500" style={{ width: `${milestoneProgress(data.milestones)}%` }} />
                  </div>
                </div>
                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">Milestones</p>
                  {data.milestones.length === 0 ? (
                    <p className="text-sm text-slate-500">Milestones appear once a proposal is approved.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {data.milestones.map((m) => (
                        <div key={m.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2">
                          <div className="min-w-0">
                            <p className="text-sm text-slate-900">{m.phase}</p>
                            <p className="text-xs text-slate-500">Unlocks week {m.unlocks_at_week}{m.notes ? ` · ${m.notes}` : ""}</p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {isMilestoneOverdue(m, data.milestones) && <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-xs text-red-700">Overdue</span>}
                            <Badge value={m.status} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">Uploaded documents</p>
                  {data.uploads.length === 0 ? (
                    <p className="text-sm text-slate-500">No documents uploaded for this project yet.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {data.uploads.map((u) => (
                        <div key={u.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm text-slate-900">{u.original_filename}</p>
                            <p className="text-xs text-slate-500">Version {u.version_number} · {new Date(u.uploaded_at).toLocaleDateString()} · {u.uploaded_by_name || "Team"}</p>
                          </div>
                          <Btn variant="outline" onClick={async () => {
                            try { await downloadUpload(selected, u); } catch { toast("Download failed", "error"); }
                          }}>Download</Btn>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </LoadingOrError>
        )}
      </div>
    </Modal>
  );
}
