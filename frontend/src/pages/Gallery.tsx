import { useState } from "react";
import { Link } from "react-router-dom";
import { get, type Project } from "../lib/api";
import { Badge, Card, Empty, Input, LoadingOrError, Page, Select, SourceBadge } from "../components/ui";
import ThemeToggle from "../components/ThemeToggle";
import { useApi } from "../components/ui";

export default function Gallery() {
  const [domain, setDomain] = useState("");
  const [query, setQuery] = useState("");
  const { data, loading, error, reload } = useApi(() => get<Project[]>("/projects/gallery"), []);
  const projects = (data || []).filter((p) =>
    (!domain || p.domain === domain)
    && (!query || p.title.toLowerCase().includes(query.toLowerCase())
      || p.description.toLowerCase().includes(query.toLowerCase())),
  );
  const domains = [...new Set((data || []).map((p) => p.domain))].sort();

  return (
    <Page
      title="Project Gallery"
      subtitle="Approved projects from the live archive. Mentor names are kept admin-only, so they are not shown here."
      actions={<><ThemeToggle /><Link to="/login" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500">Log in to participate</Link></>}
    >
      <div className="mb-6 grid gap-3 sm:grid-cols-[1fr_220px]">
        <Input placeholder="Search projects…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Select value={domain} onChange={(e) => setDomain(e.target.value)}>
          <option value="">All domains</option>
          {domains.map((d) => <option key={d} value={d}>{d}</option>)}
        </Select>
      </div>
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {projects.length === 0 ? (
          <Empty
            title="No approved projects yet"
            hint="Approved projects appear here automatically once mentors approve proposals or the historical archive is seeded."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((p) => (
              <Card key={p.id} className="transition hover:border-blue-500/30">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-xs text-cyan-700">{p.domain}</span>
                  <Badge value={p.status} />
                  {p.is_historical && <SourceBadge source="similarity" />}
                </div>
                <h3 className="mt-3 font-display text-base font-semibold leading-snug text-slate-900">{p.title}</h3>
                <p className="mt-2 line-clamp-4 text-sm leading-relaxed text-slate-500">{p.description}</p>
                {p.is_historical && (
                  <p className="mt-3 text-xs text-slate-500">Past-year archive · {p.academic_year || "—"}</p>
                )}
              </Card>
            ))}
          </div>
        )}
      </LoadingOrError>
    </Page>
  );
}
