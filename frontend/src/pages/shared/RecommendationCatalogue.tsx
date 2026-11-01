import { useEffect, useState } from "react";
import { del, get, post, put, PROPOSAL_DOMAINS, ACADEMIC_YEARS, DIFFICULTY_LEVELS, type ProjectIdea } from "../../lib/api";
import { Btn, Card, Field, Input, LoadingOrError, Page, Select, Textarea, useToast } from "../../components/ui";

const EMPTY = {
  title: "", description: "", domain: PROPOSAL_DOMAINS[1], required_skills: "",
  suggested_years: [] as string[], difficulty: "Beginner", technologies: "",
  learning_objectives: "", tags: "",
};

export default function RecommendationCatalogue() {
  const { toast } = useToast();
  const [ideas, setIdeas] = useState<ProjectIdea[]>([]);
  const [showInactive, setShowInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ProjectIdea | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setIdeas(await get<ProjectIdea[]>(`/recommendation-ideas?include_inactive=${showInactive}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load catalogue");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [showInactive]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (key: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const startEdit = (idea: ProjectIdea) => {
    setEditing(idea);
    setForm({
      title: idea.title, description: idea.description, domain: idea.domain,
      required_skills: idea.required_skills.join(", "),
      suggested_years: idea.suggested_years, difficulty: idea.difficulty,
      technologies: idea.technologies.join(", "),
      learning_objectives: idea.learning_objectives.join("\n"),
      tags: idea.tags.join(", "),
    });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        title: form.title, description: form.description, domain: form.domain,
        required_skills: form.required_skills.split(",").map((s) => s.trim()).filter(Boolean),
        suggested_years: form.suggested_years, difficulty: form.difficulty,
        technologies: form.technologies.split(",").map((s) => s.trim()).filter(Boolean),
        learning_objectives: form.learning_objectives.split("\n").map((s) => s.trim()).filter(Boolean),
        tags: form.tags.split(",").map((s) => s.trim()).filter(Boolean),
      };
      if (editing) await put(`/recommendation-ideas/${editing.id}`, payload);
      else await post("/recommendation-ideas", payload);
      toast(editing ? "Idea updated" : "Idea added", "success");
      setEditing(null);
      setForm(EMPTY);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Save failed", "error");
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (idea: ProjectIdea) => {
    try {
      if (idea.is_active) await del(`/recommendation-ideas/${idea.id}`);
      else await put(`/recommendation-ideas/${idea.id}`, { is_active: true });
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Update failed", "error");
    }
  };

  return (
    <Page
      title="Recommendation Catalogue"
      subtitle="Curated project SUGGESTIONS for the recommendation engine. These are not historical or approved projects — students see them labelled as suggestions, scored by the weighted engine."
    >
      <Card title={editing ? "Edit idea" : "Add a new idea"}>
        <form onSubmit={save} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title"><Input value={form.title} onChange={set("title")} required /></Field>
            <Field label="Domain">
              <Select value={form.domain} onChange={set("domain")}>
                {PROPOSAL_DOMAINS.map((d) => <option key={d} value={d}>{d}</option>)}
              </Select>
            </Field>
            <Field label="Difficulty">
              <Select value={form.difficulty} onChange={set("difficulty")}>
                {DIFFICULTY_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Suggested years">
              <div className="flex flex-wrap gap-2">
                {ACADEMIC_YEARS.map((y) => {
                  const on = form.suggested_years.includes(y);
                  return (
                    <button key={y} type="button" onClick={() => setForm((f) => ({
                      ...f, suggested_years: on ? f.suggested_years.filter((x) => x !== y) : [...f.suggested_years, y],
                    }))} className={`rounded-full border px-3 py-1 text-xs font-medium ${on ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white text-slate-700"}`}>
                      {y}
                    </button>
                  );
                })}
              </div>
            </Field>
          </div>
          <Field label="Description"><Textarea value={form.description} onChange={set("description")} required /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Required skills (comma-separated)"><Input value={form.required_skills} onChange={set("required_skills")} /></Field>
            <Field label="Technologies (comma-separated)"><Input value={form.technologies} onChange={set("technologies")} /></Field>
            <Field label="Tags for interest matching (comma-separated)"><Input value={form.tags} onChange={set("tags")} /></Field>
          </div>
          <Field label="Learning objectives (one per line)"><Textarea value={form.learning_objectives} onChange={set("learning_objectives")} /></Field>
          <div className="flex gap-2">
            <Btn type="submit" disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Add idea"}</Btn>
            {editing && <Btn variant="ghost" onClick={() => { setEditing(null); setForm(EMPTY); }}>Cancel</Btn>}
          </div>
        </form>
      </Card>

      <div className="my-4">
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          Show inactive ideas (hidden from students)
        </label>
      </div>

      <LoadingOrError loading={loading} error={error} onRetry={load}>
        <div className="flex flex-col gap-3">
          {ideas.map((idea) => (
            <Card key={idea.id} title={idea.title} subtitle={`${idea.domain} · ${idea.difficulty} · ${idea.suggested_years.join(", ") || "any year"} · ${idea.is_active ? "Active" : "Inactive"}`}>
              <p className="text-sm text-slate-600">{idea.description}</p>
              <p className="mt-2 text-sm text-slate-600">
                Skills: {idea.required_skills.join(", ") || "—"} · Tech: {idea.technologies.join(", ") || "—"}
              </p>
              <div className="mt-3 flex gap-2">
                <Btn variant="outline" onClick={() => startEdit(idea)}>Edit</Btn>
                <Btn variant={idea.is_active ? "danger" : "primary"} onClick={() => toggleActive(idea)}>
                  {idea.is_active ? "Deactivate" : "Reactivate"}
                </Btn>
              </div>
            </Card>
          ))}
          {ideas.length === 0 && <p className="text-sm text-slate-500">No ideas in the catalogue yet.</p>}
        </div>
      </LoadingOrError>
    </Page>
  );
}
