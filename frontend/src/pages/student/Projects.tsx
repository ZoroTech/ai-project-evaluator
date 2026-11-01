import { useState } from "react";
import { get, type Project } from "../../lib/api";
import { Card, Empty, Input, LoadingOrError, Modal, Page, Select, useApi } from "../../components/ui";

// The historical approved-project library: ONLY approved projects from
// previous academic years. Current-year proposals never appear here —
// they live on the Proposal Submission page. Mentor names stay admin-only
// and are not shown here.
export default function StudentProjects() {
  const [domain, setDomain] = useState("");
  const [year, setYear] = useState("");
  const [semester, setSemester] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Project | null>(null);
  const { data, loading, error, reload } = useApi(
    () => get<Project[]>("/projects/gallery?is_historical=true"), []);
  const all = data || [];
  const years = [...new Set(all.map((p) => p.academic_year).filter(Boolean) as string[])].sort();
  const semesters = [...new Set(all.map((p) => p.semester).filter(Boolean) as string[])].sort();
  const domains = [...new Set(all.map((p) => p.domain))].sort();

  const q = query.trim().toLowerCase();
  const projects = all.filter((p) =>
    (!domain || p.domain === domain)
    && (!year || p.academic_year === year)
    && (!semester || p.semester === semester)
    && (!q || `${p.title} ${p.description} ${p.domain}`.toLowerCase().includes(q)),
  );

  return (
    <Page
      title="Past-Year Projects"
      subtitle="Approved projects from previous academic years, from the department archive. Explore what has already been built before choosing your own topic."
    >
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input placeholder="Search title or keywords…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Select value={domain} onChange={(e) => setDomain(e.target.value)}>
          <option value="">All domains</option>
          {domains.map((d) => <option key={d} value={d}>{d}</option>)}
        </Select>
        <Select value={year} onChange={(e) => setYear(e.target.value)}>
          <option value="">All academic years</option>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </Select>
        <Select value={semester} onChange={(e) => setSemester(e.target.value)}>
          <option value="">All semesters</option>
          {semesters.map((s) => <option key={s} value={s}>{s}</option>)}
        </Select>
      </div>
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {projects.length === 0 ? (
          <Empty title="No past-year projects match" hint="Try clearing a filter, or check back once the archive grows." />
        ) : (
          <>
            <p className="mb-4 text-sm text-slate-500">
              Showing {projects.length} approved past-year project{projects.length === 1 ? "" : "s"}.
              Click any project for its full details.
            </p>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {projects.map((p) => (
                <button key={p.id} type="button" onClick={() => setSelected(p)} className="text-left">
                  <Card title={p.title} subtitle={`${p.domain} · ${p.academic_year || "Year not recorded"}${p.semester ? ` · ${p.semester}` : ""}`}>
                    <p className="line-clamp-4 text-sm leading-relaxed text-slate-500">{p.description}</p>
                    <p className="mt-3 text-xs text-blue-700">View full details →</p>
                  </Card>
                </button>
              ))}
            </div>
          </>
        )}
      </LoadingOrError>

      {selected && (
        <Modal title={selected.title} onClose={() => setSelected(null)}>
          <div className="flex flex-col gap-4">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <div><dt className="text-xs uppercase tracking-wider text-slate-500">Domain</dt><dd className="text-slate-700">{selected.domain}</dd></div>
              <div><dt className="text-xs uppercase tracking-wider text-slate-500">Academic year</dt><dd className="text-slate-700">{selected.academic_year || "Not recorded in the archive"}</dd></div>
              <div><dt className="text-xs uppercase tracking-wider text-slate-500">Semester</dt><dd className="text-slate-700">{selected.semester || "Not recorded in the archive"}</dd></div>
              <div><dt className="text-xs uppercase tracking-wider text-slate-500">Team</dt><dd className="text-slate-700">
                {selected.members.length > 0
                  ? selected.members.map((m) => m.student_name || `#${m.student_id}`).join(", ")
                  : "Team details not available in the archive"}
              </dd></div>
              {selected.team_name && <div><dt className="text-xs uppercase tracking-wider text-slate-500">Group</dt><dd className="text-slate-700">{selected.team_name}</dd></div>}
              {selected.batch && <div><dt className="text-xs uppercase tracking-wider text-slate-500">Batch</dt><dd className="text-slate-700">{selected.batch}</dd></div>}
            </dl>
            <div>
              <p className="mb-1 text-xs uppercase tracking-wider text-slate-500">Description</p>
              <p className="text-sm leading-relaxed text-slate-600">{selected.description}</p>
            </div>
            <p className="text-xs text-slate-500">
              Archive record — mentor names are not shown to students. Use this project as
              reference when shaping your own proposal, and check similarity before submitting.
            </p>
          </div>
        </Modal>
      )}
    </Page>
  );
}
