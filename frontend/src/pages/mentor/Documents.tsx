import { useMemo, useState } from "react";
import { get, type Group, type Project, type Upload } from "../../lib/api";
import { downloadUpload } from "../../lib/download";
import { Btn, Card, Empty, Field, LoadingOrError, Page, Select, useApi, useToast } from "../../components/ui";

/** Documents uploaded by the mentor's assigned groups, across all their
 * projects. Access follows the same project-access rule as the backend:
 * teachers only ever receive their own assigned projects from /projects. */
export default function MentorDocuments() {
  const { toast } = useToast();
  const [groupId, setGroupId] = useState("");
  const { data, loading, error, reload } = useApi(async () => {
    const [projects, groups] = await Promise.all([get<Project[]>("/projects"), get<Group[]>("/groups")]);
    const rows = await Promise.all(projects.map(async (p) => {
      try {
        const uploads = await get<Upload[]>(`/projects/${p.id}/uploads`);
        return uploads.map((u) => ({ project: p, upload: u }));
      } catch {
        return [] as { project: Project; upload: Upload }[];
      }
    }));
    return { projects, groups, rows: rows.flat() };
  }, []);

  const groupOf = (p: Project) =>
    data?.groups.find((g) => g.id === p.group_id) ??
    data?.groups.find((g) => g.members.some((gm) => p.members.some((pm) => pm.student_id === gm.student_id)));

  const filtered = useMemo(() => {
    if (!data) return [] as { project: Project; upload: Upload }[];
    const list = groupId ? data.rows.filter(({ project }) => String(groupOf(project)?.id) === groupId) : data.rows;
    return [...list].sort((a, b) => b.upload.uploaded_at.localeCompare(a.upload.uploaded_at));
  }, [data, groupId]);

  return (
    <Page title="Project Documents" subtitle="Files uploaded by your assigned groups. Downloads follow the same access rule as the rest of the mentor role — only your own groups' projects appear here.">
      <div className="mb-6 max-w-xs">
        <Field label="Group">
          <Select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">All assigned groups</option>
            {data?.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </Select>
        </Field>
      </div>
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (filtered.length === 0 ? (
          <Empty title="No documents yet" hint="When a group uploads project files, they appear here with version and date." />
        ) : (
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="text-xs uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-2">Project</th>
                    <th className="px-3 py-2">Group</th>
                    <th className="px-3 py-2">File</th>
                    <th className="px-3 py-2">Upload date</th>
                    <th className="px-3 py-2">Version</th>
                    <th className="px-3 py-2">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(({ project, upload: u }) => (
                    <tr key={u.id} className="border-t border-slate-200">
                      <td className="px-3 py-2.5 font-medium text-slate-900">{project.title}</td>
                      <td className="px-3 py-2.5 text-slate-500">{groupOf(project)?.name || "—"}</td>
                      <td className="px-3 py-2.5 text-slate-500">{u.original_filename}</td>
                      <td className="px-3 py-2.5 text-slate-500">{new Date(u.uploaded_at).toLocaleDateString()}</td>
                      <td className="px-3 py-2.5 text-slate-500">v{u.version_number}</td>
                      <td className="px-3 py-2.5">
                        <Btn variant="outline" onClick={async () => {
                          try { await downloadUpload(project, u); } catch { toast("Download failed", "error"); }
                        }}>Download</Btn>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ))}
      </LoadingOrError>
    </Page>
  );
}
