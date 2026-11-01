import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { get, type ScoredProjectIdea } from "../../lib/api";
import { Btn, Card, LoadingOrError, Page, Select } from "../../components/ui";

const FACTORS: { key: keyof ScoredProjectIdea["breakdown"]; label: string; weight: string }[] = [
  { key: "skills", label: "Skills", weight: "35%" },
  { key: "domain", label: "Domain", weight: "20%" },
  { key: "interests", label: "Interests", weight: "15%" },
  { key: "year", label: "Academic year", weight: "15%" },
  { key: "difficulty", label: "Difficulty", weight: "15%" },
];

export default function StudentRecommendations() {
  const navigate = useNavigate();
  const [ideas, setIdeas] = useState<ScoredProjectIdea[]>([]);
  const [limit, setLimit] = useState(8);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setIdeas(await get<ScoredProjectIdea[]>(`/recommendations/ideas?limit=${limit}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load recommendations");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [limit]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Page
      title="Project Recommendations"
      subtitle="Curated project suggestions — not past-year or approved projects — ranked by how well they fit your profile. Scores are computed from your skills, domains, interests, year, and experience level."
    >
      <div className="mb-4 flex items-center gap-3">
        <label className="text-sm text-slate-600" htmlFor="rec-limit">Show</label>
        <Select id="rec-limit" value={String(limit)} onChange={(e) => setLimit(Number(e.target.value))}>
          <option value="5">Top 5</option>
          <option value="8">Top 8</option>
          <option value="10">Top 10</option>
        </Select>
        <span className="text-sm text-slate-500">
          Weights: Skills 35% · Domain 20% · Interests 15% · Year 15% · Difficulty 15%
        </span>
      </div>
      <LoadingOrError loading={loading} error={error} onRetry={load}>
        {ideas.length === 0 && (
          <Card title="No suggestions yet">
            <p className="text-sm text-slate-600">
              No active project ideas are in the catalogue. Ask your coordinator or admin to add some, or fill in your profile first.
            </p>
          </Card>
        )}
        <div className="flex flex-col gap-4">
          {ideas.map((idea) => (
            <Card key={idea.id} title={idea.title} subtitle={`${idea.domain} · ${idea.difficulty} · Suggested for ${idea.suggested_years.join(", ") || "any year"}`}>
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <span className="rounded-full bg-blue-600 px-3 py-1 text-sm font-bold text-white">
                    {idea.overall}% compatible
                  </span>
                  <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                    Suggestion — not an approved or completed project
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-slate-700">{idea.description}</p>
                <p className="text-sm leading-relaxed text-slate-700">
                  <strong>Why recommended:</strong> {idea.explanation}
                </p>
                <div className="grid gap-2 sm:grid-cols-5">
                  {FACTORS.map((f) => (
                    <div key={f.key} className="rounded-lg border border-slate-200 px-3 py-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{f.label} · {f.weight}</p>
                      <p className="text-lg font-bold text-slate-900">{idea.breakdown[f.key]}%</p>
                    </div>
                  ))}
                </div>
                <div className="grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <p className="font-semibold text-slate-900">Required skills</p>
                    <p className="text-slate-600">{idea.required_skills.join(", ") || "None listed"}</p>
                    <p className="mt-2 font-semibold text-slate-900">Skills you already have</p>
                    <p className="text-slate-600">{idea.matching_skills.join(", ") || "None yet — this idea would teach you new skills"}</p>
                    <p className="mt-2 font-semibold text-slate-900">Skills to learn</p>
                    <p className="text-slate-600">{idea.missing_skills.join(", ") || "None — you cover everything listed"}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-900">Technologies</p>
                    <p className="text-slate-600">{idea.technologies.join(", ") || "—"}</p>
                    <p className="mt-2 font-semibold text-slate-900">Learning objectives</p>
                    <ul className="list-disc pl-5 text-slate-600">
                      {idea.learning_objectives.map((o) => <li key={o}>{o}</li>)}
                    </ul>
                  </div>
                </div>
                <div>
                  <Btn variant="outline" onClick={() => navigate("/student/proposal", { state: { ideaTitle: idea.title, ideaDescription: idea.description, ideaDomain: idea.domain } })}>
                    Use as inspiration
                  </Btn>
                  <span className="ml-3 text-xs text-slate-500">
                    Prefills the proposal form with this idea's title, description, and domain — you still write and submit your own proposal.
                  </span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      </LoadingOrError>
      <p className="mt-4 text-xs text-slate-500">
        Scores are a transparent weighted calculation (see your profile page for the factors), not an AI judgement — and
        a suggestion here is never a claim that the project was previously approved or completed.{" "}
        <Link to="/student/profile" className="text-blue-700 underline">Update your profile</Link> to change your recommendations.
      </p>
    </Page>
  );
}
