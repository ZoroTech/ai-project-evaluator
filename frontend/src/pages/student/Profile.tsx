import { useEffect, useState } from "react";
import { get, put, PROPOSAL_DOMAINS, DIFFICULTY_LEVELS, type StudentProfile } from "../../lib/api";
import { Btn, Card, Field, Input, LoadingOrError, Page, Select, Textarea, useToast } from "../../components/ui";

export default function StudentProfilePage() {
  const { toast } = useToast();
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    roll_number: "", branch: "", division: "", batch: "",
    skills: "", interests: "", github_url: "",
    preferred_domains: [] as string[], experience_level: "", preferred_technologies: "",
  });

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const p = await get<StudentProfile>("/students/me");
      setProfile(p);
      setForm({
        roll_number: p.roll_number || "", branch: p.branch || "",
        division: p.division || "", batch: p.batch || "",
        skills: (p.skills || []).join(", "), interests: (p.interests || []).join(", "),
        github_url: p.github_url || "",
        preferred_domains: p.preferred_domains || [],
        experience_level: p.experience_level || "",
        preferred_technologies: (p.preferred_technologies || []).join(", "),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load profile");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const set = (key: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      // Year is deliberately NOT sent: the backend ignores it for students
      // (only an admin may change the registered year).
      await put("/students/me", {
        roll_number: form.roll_number || null,
        branch: form.branch || null,
        division: form.division || null,
        batch: form.batch || null,
        skills: form.skills.split(",").map((s) => s.trim()).filter(Boolean),
        interests: form.interests.split(",").map((s) => s.trim()).filter(Boolean),
        github_url: form.github_url || null,
        preferred_domains: form.preferred_domains,
        experience_level: form.experience_level || null,
        preferred_technologies: form.preferred_technologies.split(",").map((s) => s.trim()).filter(Boolean),
      });
      toast("Profile saved", "success");
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Save failed", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Page
      title="Profile & Skills"
      subtitle="Your skills and interests power AI recommendations — the more specific they are, the better the matches."
    >
      <LoadingOrError loading={loading} error={error} onRetry={load}>
        {profile && (
          <Card title={profile.user.full_name} subtitle={`${profile.user.email} · ${profile.user.email_verified ? "Email verified" : "Email not verified yet"}`}>
            <form onSubmit={save} className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Roll number"><Input value={form.roll_number} onChange={set("roll_number")} /></Field>
                <Field label="Branch"><Input value={form.branch} onChange={set("branch")} placeholder="e.g. Computer Engineering" /></Field>
                <Field label="Year" hint="Set by admin/coordinator from your registered details — you cannot change it here">
                  <Input value={profile.year || "—"} readOnly />
                </Field>
                <Field label="Division"><Input value={form.division} onChange={set("division")} placeholder="e.g. A" /></Field>
                <Field label="Batch" hint="Groups are formed within one batch — keep this accurate">
                  <Input value={form.batch} onChange={set("batch")} placeholder="e.g. B1" />
                </Field>
                <Field label="GitHub URL"><Input value={form.github_url} onChange={set("github_url")} placeholder="https://github.com/…" /></Field>
              </div>
              <Field label="Skills" hint="Comma-separated, e.g. Python, React, TensorFlow">
                <Textarea value={form.skills} onChange={set("skills")} />
              </Field>
              <Field label="Interests" hint="Comma-separated, e.g. computer vision, web apps, IoT">
                <Textarea value={form.interests} onChange={set("interests")} />
              </Field>
              <Field label="Preferred domains" hint="These drive the Domain factor (20%) of your project recommendations">
                <div className="flex flex-wrap gap-2">
                  {PROPOSAL_DOMAINS.map((d) => {
                    const on = form.preferred_domains.includes(d);
                    return (
                      <button key={d} type="button" onClick={() => setForm((f) => ({
                        ...f,
                        preferred_domains: on ? f.preferred_domains.filter((x) => x !== d) : [...f.preferred_domains, d],
                      }))} className={`rounded-full border px-3 py-1 text-xs font-medium ${on ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white text-slate-700"}`}>
                        {d}
                      </button>
                    );
                  })}
                </div>
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Experience level" hint="Drives the Difficulty factor (15%) of your recommendations">
                  <Select value={form.experience_level} onChange={set("experience_level")}>
                    <option value="">Select level</option>
                    {DIFFICULTY_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                  </Select>
                </Field>
                <Field label="Preferred technologies" hint="Comma-separated, e.g. React, Python, PostgreSQL">
                  <Input value={form.preferred_technologies} onChange={set("preferred_technologies")} />
                </Field>
              </div>
              <Btn type="submit" disabled={saving} className="self-start">
                {saving ? "Saving…" : "Save profile"}
              </Btn>
            </form>
          </Card>
        )}
      </LoadingOrError>
    </Page>
  );
}
