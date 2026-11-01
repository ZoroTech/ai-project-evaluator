import { useState } from "react";
import { useLocation } from "react-router-dom";
import { get, post, put, type Group, type Project, type StudentProfile } from "../../lib/api";
import {
  Badge, Btn, Card, Empty, Field, Input, LoadingOrError, Page, Select, SourceBadge, Textarea, useApi, useToast,
} from "../../components/ui";

// Proposals belong to groups, not to individual students. The coordinator
// creates the group, assigns its mentor and its leader; the leader submits
// on behalf of the whole group. No mentor picker, no member picker — the
// server attaches the group's mentor and every group member automatically.
const PROJECT_DOMAINS = [
  "Artificial Intelligence & Machine Learning",
  "Web Development",
  "Mobile Application Development",
  "Internet of Things & Embedded Systems",
  "Data Science & Analytics",
  "Cybersecurity & Networks",
  "Other / Interdisciplinary",
];
const MAX_PROPOSALS = 3;

interface SimilarResult {
  project_id: number;
  title: string;
  domain: string;
  academic_year?: string | null;
  semester?: string | null;
  description_similarity: number;
  source: string;
}
interface SimilarResponse {
  results: SimilarResult[];
  warning?: string | null;
  suggestions: string[];
  suggestions_source: string;
}

function fmtDate(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export default function Proposal() {
  const { toast } = useToast();
  const { data, loading, error, reload } = useApi(async () => {
    const [projects, groups, me] = await Promise.all([
      get<Project[]>("/projects"),
      get<Group[]>("/groups/mine"),
      get<StudentProfile>("/students/me"),
    ]);
    const group = groups[0] || null;
    const groupProjects = group
      ? projects.filter((p) => p.group_id === group.id || p.members.some((m) => group.members.some((gm) => gm.student_id === m.student_id)))
      : [];
    return { group, projects: groupProjects, me };
  }, []);

  // "Use as inspiration" from the Recommendations page prefills the form
  // via navigation state — the student still writes and submits their own
  // proposal; nothing here is auto-submitted.
  const location = useLocation();
  const inspiration = (location.state || {}) as { ideaTitle?: string; ideaDescription?: string; ideaDomain?: string };
  const [title, setTitle] = useState(inspiration.ideaTitle || "");
  const [description, setDescription] = useState(inspiration.ideaDescription || "");
  const [domain, setDomain] = useState(inspiration.ideaDomain || "");
  // Optional detail fields for the mentor's proposal detail view. They
  // give the mentor more to review; they never gate submission.
  const [problem, setProblem] = useState("");
  const [solution, setSolution] = useState("");
  const [tech, setTech] = useState("");
  const [outcomes, setOutcomes] = useState("");
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [similar, setSimilar] = useState<SimilarResponse | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editDomain, setEditDomain] = useState("");
  const [editProblem, setEditProblem] = useState("");
  const [editSolution, setEditSolution] = useState("");
  const [editTech, setEditTech] = useState("");
  const [editOutcomes, setEditOutcomes] = useState("");

  const group = data?.group || null;
  const proposals = data?.projects || [];
  const approved = proposals.find((p) => p.status === "approved") || null;
  const leaderMember = group?.members.find((m) => m.is_leader) || null;
  const amLeader = !!group && !!data && leaderMember?.student_id === data.me.id;
  const submittedCount = proposals.filter((p) => p.status !== "rejected").length;
  const canSubmitMore = !approved && submittedCount < MAX_PROPOSALS;
  const formReady = title.trim() && description.trim() && domain;

  const checkSimilarity = async () => {
    if (!formReady) {
      toast("Fill in the title, description and domain first", "error");
      return;
    }
    setChecking(true);
    try {
      const res = await post<SimilarResponse>("/projects/similarity-check", { title, description, domain });
      setSimilar(res);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Similarity check failed", "error");
    } finally {
      setChecking(false);
    }
  };

  const submitProposal = async () => {
    if (!formReady) {
      toast("Fill in the title, description and domain first", "error");
      return;
    }
    setSubmitting(true);
    try {
      await post("/projects", {
        title, description, domain,
        problem_statement: problem.trim() || null,
        proposed_solution: solution.trim() || null,
        technologies: tech.trim() || null,
        expected_outcomes: outcomes.trim() || null,
      });
      toast("Proposal submitted for mentor review", "success");
      setTitle(""); setDescription(""); setDomain("");
      setProblem(""); setSolution(""); setTech(""); setOutcomes(""); setSimilar(null);
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Submission failed", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (p: Project) => {
    setEditingId(p.id);
    setEditTitle(p.title);
    setEditDescription(p.description);
    setEditDomain(p.domain);
    setEditProblem(p.problem_statement || "");
    setEditSolution(p.proposed_solution || "");
    setEditTech(p.technologies || "");
    setEditOutcomes(p.expected_outcomes || "");
  };

  const submitEdit = async (p: Project) => {
    if (!editTitle.trim() || !editDescription.trim() || !editDomain) {
      toast("Fill in the title, description and domain first", "error");
      return;
    }
    try {
      await put(`/projects/${p.id}`, {
        title: editTitle, description: editDescription, domain: editDomain,
        problem_statement: editProblem.trim() || null,
        proposed_solution: editSolution.trim() || null,
        technologies: editTech.trim() || null,
        expected_outcomes: editOutcomes.trim() || null,
      });
      toast("Proposal updated and resubmitted for review", "success");
      setEditingId(null);
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Resubmission failed", "error");
    }
  };

  return (
    <Page
      title="Proposal Submission"
      subtitle="Your group's proposals. Only the group leader submits — on behalf of the whole group, to your assigned mentor."
    >
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (
          <div className="flex flex-col gap-6">
            {!group ? (
              <Empty title="No group assigned yet" hint="The project coordinator creates groups, adds students, assigns the group leader and the mentor. You cannot submit a proposal until you belong to a group." />
            ) : (
              <>
                <Card title={`${group.name} · Group #${group.id}`} subtitle={`Batch ${group.batch}${group.division ? ` · Division ${group.division}` : ""}${group.academic_year ? ` · ${group.academic_year}` : ""} · Mentor: ${group.mentor_name || "not assigned yet"}`}>
                  <p className="text-sm text-slate-500">
                    Members: {group.members.map((m) => `${m.student_name || `#${m.student_id}`}${m.is_leader ? " (leader)" : ""}`).join(", ")}
                  </p>
                  {!amLeader && (
                    <p className="mt-2 text-sm text-amber-700">
                      Only the group leader{leaderMember ? ` (${leaderMember.student_name})` : ""} can submit or edit proposals. You can view every proposal and its feedback below.
                    </p>
                  )}
                </Card>

                {approved && (
                  <Card title="Approved project" subtitle="One proposal per group can be approved. Further submissions are closed.">
                    <p className="text-lg font-semibold text-slate-900">{approved.title}</p>
                    <p className="mt-1 text-sm text-slate-500">{approved.domain} · Approved {fmtDate(approved.reviewed_at)}</p>
                    {approved.feedback && <p className="mt-2 text-sm text-slate-600">Mentor feedback: {approved.feedback}</p>}
                  </Card>
                )}

                {amLeader && !approved && (
                  <Card title="Submit a proposal" subtitle={`Your group can submit up to ${MAX_PROPOSALS} proposals. ${submittedCount} submitted so far (rejected proposals don't count).`}>
                    {!canSubmitMore ? (
                      <p className="text-sm text-amber-700">
                        Your group has reached the maximum of {MAX_PROPOSALS} proposals. The mentor reviews them and approves one.
                      </p>
                    ) : (
                      <div className="flex flex-col gap-4">
                        <Field label="Project title">
                          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Smart Attendance System using Face Recognition" />
                        </Field>
                        <Field label="Project description" hint="What will you build, and for whom? Be specific — this text is what similarity is checked against.">
                          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={5} placeholder="Describe the problem, the approach, and the main features." />
                        </Field>
                        <Field label="Project domain">
                          <Select value={domain} onChange={(e) => setDomain(e.target.value)}>
                            <option value="">Select a domain…</option>
                            {PROJECT_DOMAINS.map((d) => <option key={d} value={d}>{d}</option>)}
                          </Select>
                        </Field>
                        <Field label="Problem statement (optional)" hint="Shown on the mentor's proposal detail.">
                          <Textarea value={problem} onChange={(e) => setProblem(e.target.value)} rows={3} placeholder="What problem does this solve, and for whom?" />
                        </Field>
                        <Field label="Proposed solution (optional)">
                          <Textarea value={solution} onChange={(e) => setSolution(e.target.value)} rows={3} placeholder="How will you solve it, in brief?" />
                        </Field>
                        <Field label="Technologies (optional)">
                          <Input value={tech} onChange={(e) => setTech(e.target.value)} placeholder="e.g. React, FastAPI, PostgreSQL" />
                        </Field>
                        <Field label="Expected outcomes (optional)">
                          <Textarea value={outcomes} onChange={(e) => setOutcomes(e.target.value)} rows={3} placeholder="What will exist at the end of the semester?" />
                        </Field>

                        <div className="flex flex-wrap gap-3">
                          <Btn variant="outline" disabled={!formReady || checking} onClick={checkSimilarity}>
                            {checking ? "Checking…" : "Check Similarity"}
                          </Btn>
                          <Btn disabled={!formReady || submitting} onClick={submitProposal}>
                            {submitting ? "Submitting…" : "Submit Proposal"}
                          </Btn>
                        </div>
                        <p className="text-xs text-slate-500">
                          Check Similarity compares your draft against approved past-year projects — it never
                          submits anything. Submitting sends the proposal to your assigned mentor for review.
                        </p>

                        {similar && (
                          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4">
                            <p className="font-medium text-slate-900">Similar past-year projects</p>
                            {similar.warning && (
                              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">{similar.warning}</p>
                            )}
                            {similar.results.length === 0 ? (
                              <p className="text-sm text-slate-500">No close historical match found — your topic looks original against the archive.</p>
                            ) : (
                              similar.results.map((r) => (
                                <div key={r.project_id} className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2">
                                  <div className="min-w-0">
                                    <p className="font-medium text-slate-900">{r.title}</p>
                                    <p className="text-xs text-slate-500">
                                      {r.domain}{r.academic_year ? ` · ${r.academic_year}` : ""}{r.semester ? ` · ${r.semester}` : ""}
                                    </p>
                                  </div>
                                  <div className="flex shrink-0 flex-col items-end gap-1">
                                    <span className="text-sm font-semibold text-slate-900">{r.description_similarity}%</span>
                                    <SourceBadge source={r.source} />
                                  </div>
                                </div>
                              ))
                            )}
                            {similar.suggestions.length > 0 && (
                              <div>
                                <p className="mb-1 flex items-center gap-2 text-sm font-medium text-slate-900">
                                  Suggestions <SourceBadge source={similar.suggestions_source} />
                                </p>
                                <ul className="list-inside list-disc text-sm leading-relaxed text-slate-600">
                                  {similar.suggestions.map((s, i) => <li key={i}>{s}</li>)}
                                </ul>
                              </div>
                            )}
                            <p className="text-xs text-slate-500">
                              Similarity is a signal, never a verdict: it never rejects a proposal on its own.
                              You can edit the draft above and check again.
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </Card>
                )}

                <Card title="Proposal history" subtitle="Every proposal from your group, with its status and mentor feedback.">
                  {proposals.length === 0 ? (
                    <Empty title="No proposals yet" hint="The group leader's submissions appear here as soon as they are made." />
                  ) : (
                    <div className="flex flex-col gap-3">
                      {proposals.map((p) => (
                        <div key={p.id} className="rounded-xl border border-slate-200 px-4 py-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <p className="font-medium text-slate-900">{p.title}</p>
                            <Badge value={p.status} />
                          </div>
                          <p className="mt-1 text-xs text-slate-500">
                            Submitted {fmtDate(p.created_at)} · {p.domain}
                            {p.reviewed_at ? ` · Reviewed ${fmtDate(p.reviewed_at)}` : ""}
                          </p>
                          <p className="mt-2 text-sm leading-relaxed text-slate-500">{p.description}</p>
                          {[
                            { label: "Problem", value: p.problem_statement },
                            { label: "Solution", value: p.proposed_solution },
                            { label: "Technologies", value: p.technologies },
                            { label: "Expected outcomes", value: p.expected_outcomes },
                          ].filter((f) => f.value).map((f) => (
                            <p key={f.label} className="mt-1 text-sm text-slate-500">
                              <span className="font-medium text-slate-700">{f.label}: </span>{f.value}
                            </p>
                          ))}
                          {p.feedback && (
                            <div className="mt-2 rounded-lg bg-slate-50 px-3 py-2">
                              <p className="text-sm text-slate-600">
                                <span className="font-medium text-slate-700">Mentor feedback: </span>{p.feedback}
                              </p>
                              {p.status === "declined" && (
                                <p className="mt-1 text-xs text-slate-500">Required changes are in the feedback above — edit the proposal and resubmit.</p>
                              )}
                            </div>
                          )}
                          {amLeader && p.status === "declined" && editingId !== p.id && (
                            <Btn variant="outline" className="mt-3" onClick={() => startEdit(p)}>Edit & resubmit</Btn>
                          )}
                          {amLeader && p.status === "declined" && editingId === p.id && (
                            <div className="mt-3 flex flex-col gap-3">
                              <Field label="Project title">
                                <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                              </Field>
                              <Field label="Project description">
                                <Textarea value={editDescription} onChange={(e) => setEditDescription(e.target.value)} rows={4} />
                              </Field>
                              <Field label="Project domain">
                                <Select value={editDomain} onChange={(e) => setEditDomain(e.target.value)}>
                                  <option value="">Select a domain…</option>
                                  {PROJECT_DOMAINS.map((d) => <option key={d} value={d}>{d}</option>)}
                                </Select>
                              </Field>
                              <Field label="Problem statement (optional)">
                                <Textarea value={editProblem} onChange={(e) => setEditProblem(e.target.value)} rows={3} />
                              </Field>
                              <Field label="Proposed solution (optional)">
                                <Textarea value={editSolution} onChange={(e) => setEditSolution(e.target.value)} rows={3} />
                              </Field>
                              <Field label="Technologies (optional)">
                                <Input value={editTech} onChange={(e) => setEditTech(e.target.value)} />
                              </Field>
                              <Field label="Expected outcomes (optional)">
                                <Textarea value={editOutcomes} onChange={(e) => setEditOutcomes(e.target.value)} rows={3} />
                              </Field>
                              <div className="flex gap-2">
                                <Btn onClick={() => submitEdit(p)}>Resubmit</Btn>
                                <Btn variant="outline" onClick={() => setEditingId(null)}>Cancel</Btn>
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </>
            )}
          </div>
        )}
      </LoadingOrError>
    </Page>
  );
}
