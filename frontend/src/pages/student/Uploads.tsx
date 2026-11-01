import { useState } from "react";
import { API_BASE, api, get, getToken, type Project, type Upload } from "../../lib/api";
import { DEMO_MODE } from "../../lib/demo/config";
import { Btn, Card, Empty, Field, Input, LoadingOrError, Page, SourceBadge, Textarea, useApi, useToast } from "../../components/ui";

// No project picker here on purpose: documentation uploads belong to the one
// selected (approved) project, not to any of the rejected proposals.
export default function Uploads() {
  const { toast } = useToast();
  const { data: projects } = useApi(() => get<Project[]>("/projects"), []);
  const project = (projects || []).find((p) => p.status === "approved") || null;
  const { data, loading, error, reload } = useApi(
    () => (project ? get<Upload[]>(`/projects/${project.id}/uploads`) : Promise.resolve([] as Upload[])),
    [project?.id],
  );
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState("");
  const [uploading, setUploading] = useState(false);

  const upload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!project || !file) return;
    if (!file.name.toLowerCase().endsWith(".zip")) {
      toast("Please upload a .zip file of your project folder", "error");
      return;
    }
    const form = new FormData();
    form.append("file", file);
    form.append("notes", notes);
    setUploading(true);
    try {
      // Goes through the shared api() client, so Demo Mode records the
      // version locally instead of hitting the network.
      await api(`/projects/${project.id}/uploads`, { method: "POST", form });
      toast(`Version uploaded — ${file.name}`, "success");
      setFile(null);
      setNotes("");
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Upload failed", "error");
    } finally {
      setUploading(false);
    }
  };

  const download = async (u: Upload) => {
    if (!project) return;
    try {
      if (DEMO_MODE) {
        // Demo Mode stores upload records, not the archives themselves, so
        // the download is an honest manifest summary instead of a fake ZIP.
        const text = [
          `Download — ${project.title} (version ${u.version_number})`,
          `Original file: ${u.original_filename}`,
          `Files in manifest: ${u.file_manifest.map((f) => f.name).join(", ") || "none recorded"}`,
          `Notes: ${u.notes || "—"}`,
          "Sample data: no real archive is stored for this record.",
        ].join("\n");
        const blob = new Blob([text], { type: "text/plain" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${project.title.replace(/[^a-z0-9 _-]/gi, "")}_v${u.version_number}_manifest.txt`;
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
      const res = await fetch(`${API_BASE}/projects/${project.id}/uploads/${u.id}/download`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error("Download failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${project.title.replace(/[^a-z0-9 _-]/gi, "")}_v${u.version_number}.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Download failed", "error");
    }
  };

  return (
    <Page
      title="Document Uploads"
      subtitle="Versioned ZIP uploads of your project folder. Each version records a file-level diff and an honest progress summary — AI-generated when AI is configured, rule-based otherwise."
    >
      {!project ? (
        <Empty
          title="No approved project yet"
          hint="Documentation uploads belong to your one selected project. They open up once your mentor approves one of your proposals."
        />
      ) : (
        <>
          <p className="mb-6 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
            Uploading documentation for: <strong className="text-slate-900">{project.title}</strong>
            {" · "}{project.domain}
          </p>
          <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
          <Card title="Upload a new version">
            <form onSubmit={upload} className="flex flex-col gap-4">
              <Field label="Project ZIP file" hint="Max 50MB, up to 5,000 files. Unsafe paths inside the ZIP are rejected.">
                <Input type="file" accept=".zip" required onChange={(e) => setFile(e.target.files?.[0] || null)} />
              </Field>
              <Field label="What changed in this version?">
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Added login page and JWT auth; fixed dashboard crash" />
              </Field>
              <Btn type="submit" disabled={uploading || !file} className="self-start">
                {uploading ? "Uploading…" : "Upload version"}
              </Btn>
              <p className="text-xs text-slate-500">
                Uploads go to a private storage bucket through the backend — never directly from the browser,
                so storage keys never reach the frontend.
              </p>
            </form>
          </Card>

          <div>
            <LoadingOrError loading={loading} error={error} onRetry={reload}>
              {data && (data.length === 0 ? (
                <Empty title="No uploads yet" hint="Your first upload becomes version 1. Later uploads show exactly which files changed." />
              ) : (
                <div className="flex flex-col gap-3">
                  {data.map((u) => (
                    <Card key={u.id}>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="font-display text-base font-semibold text-slate-900">
                            Version {u.version_number} · {u.original_filename}
                          </h3>
                          <p className="text-xs text-slate-500">
                            {u.file_count} files · {(u.total_size_bytes / 1024).toFixed(1)} KB · by {u.uploaded_by_name || "—"} ·{" "}
                            {new Date(u.uploaded_at).toLocaleString()}
                          </p>
                        </div>
                        <Btn variant="ghost" onClick={() => download(u)}>Download</Btn>
                      </div>
                      {u.ai_progress_summary && (
                        <p className="mt-2 text-sm leading-relaxed text-slate-600">
                          {u.ai_progress_summary}
                          {u.ai_progress_source && <span className="ml-2"><SourceBadge source={u.ai_progress_source} /></span>}
                          {u.ai_activity_level && <span className="ml-2 text-xs text-slate-500">Activity: {u.ai_activity_level}</span>}
                        </p>
                      )}
                      {(u.files_added.length > 0 || u.files_modified.length > 0 || u.files_removed.length > 0) && (
                        <div className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
                          <div className="rounded-lg border border-slate-200 p-2">
                            <p className="font-medium text-emerald-700">+ Added ({u.files_added.length})</p>
                            <p className="mt-1 break-all text-slate-500">{u.files_added.slice(0, 5).join(", ")}{u.files_added.length > 5 ? "…" : ""}</p>
                          </div>
                          <div className="rounded-lg border border-slate-200 p-2">
                            <p className="font-medium text-amber-700">~ Modified ({u.files_modified.length})</p>
                            <p className="mt-1 break-all text-slate-500">{u.files_modified.slice(0, 5).join(", ")}{u.files_modified.length > 5 ? "…" : ""}</p>
                          </div>
                          <div className="rounded-lg border border-slate-200 p-2">
                            <p className="font-medium text-red-700">− Removed ({u.files_removed.length})</p>
                            <p className="mt-1 break-all text-slate-500">{u.files_removed.slice(0, 5).join(", ")}{u.files_removed.length > 5 ? "…" : ""}</p>
                          </div>
                        </div>
                      )}
                      {u.notes && <p className="mt-2 text-sm text-slate-500">Notes: {u.notes}</p>}
                    </Card>
                  ))}
                </div>
              ))}
            </LoadingOrError>
          </div>
          </div>
        </>
      )}
    </Page>
  );
}
