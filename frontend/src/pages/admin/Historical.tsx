import { useState } from "react";
import { get, type Project } from "../../lib/api";
import { Card, Empty, Input, LoadingOrError, Page, Select, useApi } from "../../components/ui";

export default function Historical() {
  const [domain, setDomain] = useState("");
  const [query, setQuery] = useState("");
  const { data, loading, error, reload } = useApi(() => get<Project[]>("/projects/gallery"), []);
  const historical = (data || []).filter((p) => p.is_historical);
  const projects = historical.filter((p) =>
    (!domain || p.domain === domain)
    && (!query || p.title.toLowerCase().includes(query.toLowerCase())
      || p.description.toLowerCase().includes(query.toLowerCase())),
  );
  const domains = [...new Set(historical.map((p) => p.domain))].sort();
  const byDomain = new Map<string, number>();
  historical.forEach((p) => byDomain.set(p.domain, (byDomain.get(p.domain) || 0) + 1));

  return (
    <Page
      title="Historical Projects"
      subtitle="The verified archive as the system sees it. These 80 records came from the department workbook — titles, descriptions, domains and academic year only. Mentor names were not in the source extract and are never invented here."
    >
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="glass rounded-2xl p-4">
          <p className="text-xs uppercase tracking-wider text-slate-500">Archived projects</p>
          <p className="mt-1 font-display text-2xl font-bold text-slate-900">{historical.length}</p>
        </div>
        <div className="glass rounded-2xl p-4 sm:col-span-2">
          <p className="text-xs uppercase tracking-wider text-slate-500">By domain</p>
          <p className="mt-1 text-sm text-slate-600">
            {[...byDomain.entries()].map(([d, n]) => `${d}: ${n}`).join(" · ") || "—"}
          </p>
        </div>
      </div>
      <div className="mb-6 grid gap-3 sm:grid-cols-[1fr_220px]">
        <Input placeholder="Search archived projects…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Select value={domain} onChange={(e) => setDomain(e.target.value)}>
          <option value="">All domains</option>
          {domains.map((d) => <option key={d} value={d}>{d}</option>)}
        </Select>
      </div>
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {projects.length === 0 ? (
          <Empty
            title="No archived projects found"
            hint="If the archive is empty, run the backend seeder (python -m app.seed) after migrating — it inserts exactly the 80 verified records, skipping any that already exist."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((p) => (
              <Card key={p.id}>
                <span className="inline-flex rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-xs text-cyan-700">{p.domain}</span>
                <h3 className="mt-3 font-display text-base font-semibold leading-snug text-slate-900">{p.title}</h3>
                <p className="mt-2 line-clamp-4 text-sm leading-relaxed text-slate-500">{p.description}</p>
                <p className="mt-3 text-xs text-slate-500">Academic year: {p.academic_year || "—"} · Source: {p.source}</p>
              </Card>
            ))}
          </div>
        )}
      </LoadingOrError>
    </Page>
  );
}
