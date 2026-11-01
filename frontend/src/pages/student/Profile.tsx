import { useEffect, useState } from "react";
import { get, put, type StudentProfile } from "../../lib/api";
import { Btn, Card, Field, Input, LoadingOrError, Page, Select, Textarea, useToast } from "../../components/ui";

export default function StudentProfilePage() {
  const { toast } = useToast();
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    roll_number: "", branch: "", year: "", division: "", batch: "",
    skills: "", interests: "", github_url: "",
  });

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const p = await get<StudentProfile>("/students/me");
      setProfile(p);
      setForm({
        roll_number: p.roll_number || "", branch: p.branch || "", year: p.year || "",
        division: p.division || "", batch: p.batch || "",
        skills: (p.skills || []).join(", "), interests: (p.interests || []).join(", "),
        github_url: p.github_url || "",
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
      await put("/students/me", {
        roll_number: form.roll_number || null,
        branch: form.branch || null,
        year: form.year || null,
        division: form.division || null,
        batch: form.batch || null,
        skills: form.skills.split(",").map((s) => s.trim()).filter(Boolean),
        interests: form.interests.split(",").map((s) => s.trim()).filter(Boolean),
        github_url: form.github_url || null,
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
                <Field label="Year">
                  <Select value={form.year} onChange={set("year")}>
                    <option value="">Select year</option>
                    <option value="FE">FE</option><option value="SE">SE</option>
                    <option value="TE">TE</option><option value="BE">BE</option>
                  </Select>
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
