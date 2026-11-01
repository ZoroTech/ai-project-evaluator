import { useState } from "react";
import GroupSelect from "../../components/GroupSelect";
import { get, type Group, type Project, type Upload } from "../../lib/api";
import { downloadUpload } from "../../lib/download";
import { yearFilterOptions } from "../../lib/years";
import { Btn, Card, Empty, Field, LoadingOrError, Modal, Page, Select, useApi, useToast } from "../../components/ui";

/** Derive a display type from the filename — uploads carry no stored
 * document-type column, so the extension is the honest signal. */
function fileType(filename: string): string {
  const dot = filename.lastIndexOf(".");
  if (dot <= 0 || dot === filename.length - 1) return "—";
  return filename.slice(dot + 1).toUpperCase();
}

/**
 * Documents, group-based: the mentor picks a Group Number and the page
 * shows that group's approved project and its documents — name, type,
 * upload date, uploaded by, version — with preview and download. Access
 * is assigned-groups only, enforced by the backend (teachers can no longer
 * list uploads of any approved project). Preview shows the upload's real
 * manifest (the files inside the ZIP) and notes, since no file-preview
 * endpoint exists; download streams the ZIP from the existing storage.
 */
export default function MentorDocuments() {
  const { toast } = useToast();
  const [group, setGroup] = useState<Group | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [year, setYear] = useState("");
  const [preview, setPreview] = useState<Upload | null>(null);
  const { data: groupsData } = useApi(() => get<Group[]>("/groups"), []);
  const { data, loading, error, reload } = useApi(
    () => (project ? get<Upload[]>(`/projects/${project.id}/uploads`) : Promise.resolve([] as Upload[])),
    [project?.id],
  );

  return (
    <Page title="Documents" subtitle="Files uploaded by your assigned groups, from the existing project storage — no second storage system. Only your own groups' documents appear here.">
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
        <Empty title="Select a group" hint="Pick a group number above. Its approved project and documents load automatically." />
      ) : !project ? (
        <Empty
          title="No documents yet for this group"
          hint="This group has no approved project yet, so there is nothing to show. Documents appear once the approved project team uploads files."
        />
      ) : (
        <>
          <Card title={project.title} subtitle={`Group #${group.id} — ${group.name} · ${project.domain}`}>
            <p className="text-sm text-slate-500">{project.description}</p>
          </Card>
          <div className="mt-4">
            <LoadingOrError loading={loading} error={error} onRetry={reload}>
              {data && (data.length === 0 ? (
                <Empty title="No documents uploaded yet" hint="When this group's team uploads project files, they appear here with version, type and uploader." />
              ) : (
                <Card>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[820px] text-left text-sm">
                      <thead>
                        <tr className="text-xs uppercase tracking-wider text-slate-500">
                          <th className="px-3 py-2">File</th>
                          <th className="px-3 py-2">Type</th>
                          <th className="px-3 py-2">Upload date</th>
                          <th className="px-3 py-2">Uploaded by</th>
                          <th className="px-3 py-2">Version</th>
                          <th className="px-3 py-2">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...data].sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at)).map((u) => (
                          <tr key={u.id} className="border-t border-slate-200">
                            <td className="px-3 py-2.5 font-medium text-slate-900">{u.original_filename}</td>
                            <td className="px-3 py-2.5 text-slate-500">{fileType(u.original_filename)}</td>
                            <td className="px-3 py-2.5 text-slate-500">{new Date(u.uploaded_at).toLocaleDateString()}</td>
                            <td className="px-3 py-2.5 text-slate-500">{u.uploaded_by_name || "Team"}</td>
                            <td className="px-3 py-2.5 text-slate-500">v{u.version_number}</td>
                            <td className="px-3 py-2.5">
                              <div className="flex gap-2">
                                <Btn variant="outline" onClick={() => setPreview(u)}>Preview</Btn>
                                <Btn variant="outline" onClick={async () => {
                                  try { await downloadUpload(project, u); } catch { toast("Download failed", "error"); }
                                }}>Download</Btn>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              ))}
            </LoadingOrError>
          </div>
        </>
      )}
      {preview && (
        <Modal title={preview.original_filename} onClose={() => setPreview(null)}>
          <div className="flex flex-col gap-3 text-sm">
            <p className="text-slate-500">
              Version {preview.version_number} · Uploaded {new Date(preview.uploaded_at).toLocaleDateString()} by {preview.uploaded_by_name || "Team"} · {preview.file_count} file{preview.file_count === 1 ? "" : "s"}
            </p>
            {preview.notes && <p className="text-slate-600">Notes: {preview.notes}</p>}
            {preview.ai_progress_summary && <p className="text-slate-600">{preview.ai_progress_summary}</p>}
            <div>
              <p className="mb-1.5 text-xs font-medium uppercase tracking-wider text-slate-500">Files in this upload</p>
              {(preview.file_manifest || []).length === 0 ? (
                <p className="text-slate-500">No file list recorded for this upload.</p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {preview.file_manifest.map((f) => (
                    <li key={f.name} className="rounded-lg border border-slate-200 px-3 py-1.5 text-slate-700">{f.name}</li>
                  ))}
                </ul>
              )}
            </div>
            <p className="text-xs text-slate-500">Full contents are available via Download — there is no in-browser file preview.</p>
          </div>
        </Modal>
      )}
    </Page>
  );
}
