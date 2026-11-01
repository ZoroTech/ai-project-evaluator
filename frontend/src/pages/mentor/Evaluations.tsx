import { useEffect, useState } from "react";
import GroupSelect from "../../components/GroupSelect";
import { get, put, type FinalEvaluation, type FinalEvaluationDetail, type Group, type Project } from "../../lib/api";
import { yearFilterOptions } from "../../lib/years";
import { Badge, Btn, Card, Empty, Field, Input, LoadingOrError, Page, Select, Textarea, useApi, useToast } from "../../components/ui";

/**
 * Final Evaluation, group-oriented: pick a Group Number and the page
 * auto-loads its approved project and group info. Criteria are the
 * configurable mentor workflow criteria — NOT an official college rubric,
 * and the page says so. Each criterion scores 1–10; total and percentage
 * are calculated automatically. Save draft, update, submit final, and view
 * previously submitted evaluations. Only the assigned mentor can save
 * (enforced by the backend); unapproved groups have nothing to evaluate.
 */
export default function MentorEvaluations() {
  const { toast } = useToast();
  const [group, setGroup] = useState<Group | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [year, setYear] = useState("");
  const [scores, setScores] = useState<Record<string, string>>({});
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);
  const { data: groupsData } = useApi(() => get<Group[]>("/groups"), []);
  const { data: projectsData } = useApi(() => get<Project[]>("/projects"), []);
  const { data, loading, error, reload } = useApi(
    () => (project ? get<FinalEvaluationDetail>(`/projects/${project.id}/final-evaluation`) : Promise.resolve(null)),
    [project?.id],
  );
  const { data: previous, reload: reloadPrevious } = useApi(
    () => get<FinalEvaluation[]>("/projects/final-evaluations").catch(() => [] as FinalEvaluation[]),
    [],
  );

  useEffect(() => {
    if (!data) return;
    const next: Record<string, string> = {};
    for (const s of data.evaluation?.scores || []) {
      if (s.score !== null && s.score !== undefined) next[s.criterion] = String(s.score);
    }
    setScores(next);
    setRemarks(data.evaluation?.overall_remarks || "");
  }, [data]);

  const criteria = data?.criteria || [];
  const scoreMax = data?.score_max || 10;
  const scoreMin = data?.score_min || 1;
  const totalMax = data?.total_max || 70;
  const entered = criteria.map((c) => scores[c]).filter((v) => v !== undefined && v !== "" && !Number.isNaN(Number(v)));
  const total = entered.reduce((sum, v) => sum + Number(v), 0);
  const percent = totalMax ? Math.round((100 * total) / totalMax * 10) / 10 : 0;
  const unscored = criteria.filter((c) => scores[c] === undefined || scores[c] === "");

  const save = async (submit: boolean) => {
    if (!project) return;
    const payloadScores: Record<string, number> = {};
    for (const [c, v] of Object.entries(scores)) {
      if (v === "") continue;
      const n = Number(v);
      if (Number.isNaN(n) || n < scoreMin || n > scoreMax) {
        toast(`"${c}" must be between ${scoreMin} and ${scoreMax}`, "error");
        return;
      }
      payloadScores[c] = n;
    }
    setSaving(true);
    try {
      await put(`/projects/${project.id}/final-evaluation`, { scores: payloadScores, overall_remarks: remarks, submit });
      toast(submit ? "Final evaluation submitted" : "Draft saved", "success");
      reload();
      reloadPrevious();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Save failed", "error");
    } finally {
      setSaving(false);
    }
  };

  const loadPrevious = (ev: FinalEvaluation) => {
    const p = (projectsData || []).find((x) => x.id === ev.project_id) || null;
    if (!p) {
      toast("That project is no longer in your list", "error");
      return;
    }
    const g = ((groupsData || []).find((x) => x.id === p.group_id)
      ?? (groupsData || []).find((x) => x.members.some((gm) => p.members.some((pm) => pm.student_id === gm.student_id))))
      || null;
    setGroup(g);
    setProject(p);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const projectOf = (ev: FinalEvaluation) => (projectsData || []).find((p) => p.id === ev.project_id);

  return (
    <Page
      title="Final Evaluation"
      subtitle="Evaluate an approved project against the mentor workflow criteria below. These criteria are configurable for this platform — they are not an official college rubric. Scores are 1–10 per criterion; the total and percentage are calculated automatically."
    >
      <div className="mb-6 grid max-w-3xl gap-3 sm:grid-cols-2">
        <Field label="Year of study">
          <Select value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="">All years</option>
            {groupsData && yearFilterOptions(groupsData).filter((o) => o.value !== "ALL").map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Select>
        </Field>
        <GroupSelect
          value={group?.id ?? null}
          year={year || null}
          onChange={(g, approved) => { setGroup(g); setProject(approved); }}
        />
      </div>
      {!group ? (
        <Empty title="Select a group" hint="Pick a group number above. Its approved project loads automatically." />
      ) : !project ? (
        <Empty
          title="Nothing to evaluate yet for this group"
          hint="Final evaluation is only available once a proposal is approved. This group has no approved project yet."
        />
      ) : (
        <LoadingOrError loading={loading} error={error} onRetry={reload}>
          {data && (
            <div className="flex flex-col gap-4">
              <Card title={project.title} subtitle={`Group #${group.id} — ${group.name} · ${project.domain}`}>
                <p className="text-sm text-slate-500">{project.description}</p>
                {data.evaluation && (
                  <p className="mt-2 text-sm text-slate-600">
                    Current status: <Badge value={data.evaluation.status} />
                    {data.evaluation.submitted_at ? ` · Submitted ${new Date(data.evaluation.submitted_at).toLocaleDateString()}` : ""}
                  </p>
                )}
              </Card>
              <p className="text-sm text-slate-600">
                Total so far: <strong className="text-slate-900">{total} / {totalMax}</strong> ({percent}%)
                {unscored.length > 0 && <span className="text-slate-500"> · {unscored.length} criterion{unscored.length === 1 ? "" : "ia"} unscored</span>}
              </p>
              {criteria.map((c) => (
                <Card key={c}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="font-display text-base font-semibold text-slate-900">{c}</h3>
                    <span className="text-sm text-slate-500">Score {scoreMin}–{scoreMax}</span>
                  </div>
                  <div className="mt-3 max-w-[160px]">
                    <Field label="Your score">
                      <Input
                        type="number" min={scoreMin} max={scoreMax} step="0.5"
                        value={scores[c] || ""}
                        onChange={(e) => setScores((x) => ({ ...x, [c]: e.target.value }))}
                        placeholder="Leave blank to skip"
                      />
                    </Field>
                  </div>
                </Card>
              ))}
              <Card title="Overall remarks" subtitle="Free text — not a scored criterion.">
                <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Overall assessment, strengths, and what the team should improve." />
              </Card>
              {unscored.length > 0 && (
                <p className="text-sm text-amber-700">
                  Submitting with unscored criteria ({unscored.join(", ")}) leaves them out of the total.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Btn variant="outline" onClick={() => save(false)} disabled={saving}>{saving ? "Saving…" : "Save draft"}</Btn>
                <Btn onClick={() => save(true)} disabled={saving}>{saving ? "Submitting…" : data.evaluation?.status === "submitted" ? "Update submitted evaluation" : "Submit final"}</Btn>
              </div>
            </div>
          )}
        </LoadingOrError>
      )}

      <div className="mt-10">
        <h2 className="mb-3 font-display text-xl font-semibold text-slate-900">Previously submitted evaluations</h2>
        {!previous || previous.length === 0 ? (
          <p className="text-sm text-slate-500">No final evaluations saved yet. Drafts and submitted evaluations appear here.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {previous.map((ev) => {
              const p = projectOf(ev);
              return (
                <button key={ev.id} type="button" onClick={() => loadPrevious(ev)}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-left hover:bg-slate-50">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{p?.title || `Project #${ev.project_id}`}</p>
                    <p className="text-xs text-slate-500">
                      {p?.group_id ? `Group #${p.group_id} · ` : ""}{ev.total} / {ev.total_max} ({ev.percent}%)
                      {ev.submitted_at ? ` · Submitted ${new Date(ev.submitted_at).toLocaleDateString()}` : ` · Updated ${new Date(ev.updated_at).toLocaleDateString()}`}
                    </p>
                  </div>
                  <Badge value={ev.status} />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Page>
  );
}
