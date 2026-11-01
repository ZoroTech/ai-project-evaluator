import { useState } from "react";
import ProjectSelect from "../../components/ProjectSelect";
import { get, put, type Evaluation, type Project } from "../../lib/api";
import { Btn, Card, Empty, Field, Input, LoadingOrError, Page, Textarea, useApi, useToast } from "../../components/ui";

export default function MentorEvaluations() {
  const { toast } = useToast();
  const [project, setProject] = useState<Project | null>(null);
  const { data, loading, error, reload } = useApi(async () => {
    if (!project) return null;
    const [evaluations, summary] = await Promise.all([
      get<Evaluation[]>(`/projects/${project.id}/evaluations`),
      get<{ total_max: number; total_scored: number; percent: number }>(`/projects/${project.id}/evaluations/summary`).catch(() => null),
    ]);
    return { evaluations, summary };
  }, [project?.id]);
  const [scores, setScores] = useState<Record<number, { score: string; comments: string }>>({});

  const save = async (e: Evaluation) => {
    const s = scores[e.id];
    if (!s) return;
    const value = Number(s.score);
    if (Number.isNaN(value) || value < 0 || value > e.max_marks) {
      toast(`Score must be between 0 and ${e.max_marks}`, "error");
      return;
    }
    try {
      await put(`/projects/${project!.id}/evaluations/${e.id}`, { teacher_score: value, comments: s.comments || null });
      toast(`"${e.criterion}" scored ${value}/${e.max_marks}`, "success");
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Save failed", "error");
    }
  };

  return (
    <Page title="Project Evaluations" subtitle="Score the rubric. AI suggestions are estimates from verifiable signals — your score is the one that counts, and it can never exceed the criterion's max marks.">
      <div className="mb-6 max-w-xl">
        <ProjectSelect value={project?.id ?? null} onChange={(p) => { setProject(p); setScores({}); }} />
      </div>
      {!project ? (
        <Empty title="Select one of your projects" hint="Evaluation criteria are created when a project is approved." />
      ) : (
        <LoadingOrError loading={loading} error={error} onRetry={reload}>
          {data && (
            <>
              {data.summary && (
                <p className="mb-4 text-sm text-slate-600">
                  Total so far: <strong className="text-slate-900">{data.summary.total_scored} / {data.summary.total_max}</strong>
                  {" "}({data.summary.percent}%)
                </p>
              )}
              {data.evaluations.length === 0 ? (
                <Empty title="No evaluation criteria yet" hint="Approve the proposal first — approval creates the rubric." />
              ) : (
                <div className="flex flex-col gap-3">
                  {data.evaluations.map((e) => {
                    const s = scores[e.id] || { score: e.teacher_score?.toString() || "", comments: e.comments || "" };
                    return (
                      <Card key={e.id}>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h3 className="font-display text-base font-semibold text-slate-900">{e.criterion}</h3>
                          <span className="text-sm text-slate-500">Max {e.max_marks} · AI suggestion: {e.ai_suggested_score ?? "not measurable from data"}</span>
                        </div>
                        <div className="mt-4 grid gap-3 sm:grid-cols-[140px_1fr_auto] sm:items-end">
                          <Field label="Your score">
                            <Input type="number" min={0} max={e.max_marks} step="0.5" value={s.score}
                              onChange={(ev) => setScores((x) => ({ ...x, [e.id]: { ...s, score: ev.target.value } }))} />
                          </Field>
                          <Field label="Comments">
                            <Textarea value={s.comments} onChange={(ev) => setScores((x) => ({ ...x, [e.id]: { ...s, comments: ev.target.value } }))} className="min-h-[44px]" />
                          </Field>
                          <Btn onClick={() => save(e)}>Save score</Btn>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </LoadingOrError>
      )}
    </Page>
  );
}
