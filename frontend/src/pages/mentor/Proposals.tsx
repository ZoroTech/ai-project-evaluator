import { useMemo, useState } from "react";
import MentorProposalDetail from "../../components/MentorProposalDetail";
import ReviewModal from "../../components/ReviewModal";
import { get, type Group, type Project } from "../../lib/api";
import { yearFilterOptions, yearLabelWithCode, yearOfProject } from "../../lib/years";
import { Badge, Btn, Empty, Field, Input, LoadingOrError, Page, Select, useApi } from "../../components/ui";

const DOMAINS = [
  "Artificial Intelligence & Machine Learning",
  "Web Development",
  "Mobile Application Development",
  "Internet of Things & Embedded Systems",
  "Data Science & Analytics",
  "Cybersecurity & Networks",
  "Other / Interdisciplinary",
];

/**
 * The central proposals table — the most important mentor page. ALL
 * proposals from ALL assigned groups in one place: the mentor never picks
 * a group first (10 groups x 3 proposals = up to 30 rows). Columns: title,
 * group number, group leader, year of study, domain, submission date, AI
 * similarity score, status, actions. Filters: year of study, group number,
 * status, domain, submission date range, plus title search.
 *
 * Similarity honesty note: the stored similarity_score is only shown when
 * a flow actually set it (no flow currently does — it stays 0). The real
 * advisory analysis is computed live in the detail view (TOP 4 historical
 * matches from the existing engine), never invented for the table.
 */
export default function MentorProposals() {
  const [query, setQuery] = useState("");
  const [groupId, setGroupId] = useState("");
  const [year, setYear] = useState("");
  const [status, setStatus] = useState("");
  const [domain, setDomain] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sort, setSort] = useState("newest");
  const [detail, setDetail] = useState<Project | null>(null);
  const [reviewing, setReviewing] = useState<Project | null>(null);
  const { data, loading, error, reload } = useApi(async () => {
    const [projects, groups] = await Promise.all([get<Project[]>("/projects"), get<Group[]>("/groups")]);
    return { projects, groups };
  }, []);

  const groupOf = (p: Project) =>
    data?.groups.find((g) => g.id === p.group_id) ??
    data?.groups.find((g) => g.members.some((gm) => p.members.some((pm) => pm.student_id === gm.student_id)));

  const filtered = useMemo(() => {
    if (!data) return [] as Project[];
    let list = [...data.projects];
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      list = list.filter((p) => p.title.toLowerCase().includes(q));
    }
    if (groupId) list = list.filter((p) => String(groupOf(p)?.id) === groupId);
    if (year) list = list.filter((p) => yearOfProject(p) === year);
    if (status) list = list.filter((p) => p.status === status);
    if (domain) list = list.filter((p) => p.domain === domain);
    if (fromDate) list = list.filter((p) => p.created_at.slice(0, 10) >= fromDate);
    if (toDate) list = list.filter((p) => p.created_at.slice(0, 10) <= toDate);
    list.sort((a, b) => sort === "oldest"
      ? a.created_at.localeCompare(b.created_at)
      : b.created_at.localeCompare(a.created_at));
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, query, groupId, year, status, domain, fromDate, toDate, sort]);

  const domainsInUse = useMemo(() => {
    const set = new Set(data?.projects.map((p) => p.domain) || []);
    return DOMAINS.filter((d) => set.has(d)).concat([...set].filter((d) => !DOMAINS.includes(d)));
  }, [data]);

  const terminal = (p: Project) => ["approved", "rejected", "not_selected"].includes(p.status);

  return (
    <Page title="Project Proposals" subtitle="Every proposal from every group assigned to you, in one table — no group selection needed. Approving links the project to its existing group and closes the group's other proposals as Not Selected; only one proposal per group can be approved.">
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Search by title"><Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search proposals…" /></Field>
        <Field label="Group number">
          <Select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">All groups</option>
            {data?.groups.map((g) => <option key={g.id} value={g.id}>Group #{g.id} — {g.name}</option>)}
          </Select>
        </Field>
        <Field label="Year of study">
          <Select value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="">All years</option>
            {data && yearFilterOptions(data.groups).filter((o) => o.value !== "ALL").map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Select>
        </Field>
        <Field label="Status">
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="under_review">Under review</option>
            <option value="approved">Approved</option>
            <option value="declined">Declined</option>
            <option value="rejected">Rejected</option>
            <option value="not_selected">Not selected</option>
          </Select>
        </Field>
        <Field label="Domain">
          <Select value={domain} onChange={(e) => setDomain(e.target.value)}>
            <option value="">All domains</option>
            {domainsInUse.map((d) => <option key={d} value={d}>{d}</option>)}
          </Select>
        </Field>
        <Field label="Submitted from"><Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></Field>
        <Field label="Submitted to"><Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} /></Field>
        <Field label="Sort by submission date">
          <Select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </Select>
        </Field>
      </div>
      <LoadingOrError loading={loading} error={error} onRetry={reload}>
        {data && (filtered.length === 0 ? (
          <Empty title="No proposals match" hint="Pending proposals from your assigned groups appear here." />
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3 font-medium">Title</th>
                  <th className="px-4 py-3 font-medium">Group</th>
                  <th className="px-4 py-3 font-medium">Leader</th>
                  <th className="px-4 py-3 font-medium">Year</th>
                  <th className="px-4 py-3 font-medium">Domain</th>
                  <th className="px-4 py-3 font-medium">Submitted</th>
                  <th className="px-4 py-3 font-medium">AI similarity</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => {
                  const g = groupOf(p);
                  const leader = p.members.find((m) => m.is_leader);
                  const py = yearOfProject(p);
                  return (
                    <tr key={p.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{p.title}</p>
                        <p className="mt-0.5 line-clamp-2 max-w-md text-xs leading-relaxed text-slate-500">{p.description}</p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700">{g ? `#${g.id}` : "—"}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700">{leader?.student_name || "—"}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700">{py ? yearLabelWithCode(py) : "—"}</td>
                      <td className="px-4 py-3 text-slate-700">{p.domain}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700">{new Date(p.created_at).toLocaleDateString()}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700">{p.similarity_score > 0 ? `${p.similarity_score.toFixed(1)}%` : "—"}</td>
                      <td className="px-4 py-3"><Badge value={p.status} /></td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="flex gap-2">
                          <Btn variant="outline" onClick={() => setDetail(p)}>View details</Btn>
                          {!terminal(p) && (
                            <Btn onClick={() => setReviewing(p)}>
                              {p.status === "pending" ? "Review" : "Update review"}
                            </Btn>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
              AI similarity is computed live in each proposal’s detail view (TOP 4 historical
              matches, advisory only). The column shows a stored score when one exists; “—”
              means no score was stored for that proposal.
            </p>
          </div>
        ))}
      </LoadingOrError>
      {detail && (
        <MentorProposalDetail project={detail} group={groupOf(detail)} onClose={() => setDetail(null)} onReview={() => { setDetail(null); setReviewing(detail); }} />
      )}
      {reviewing && (
        <ReviewModal project={reviewing} onClose={() => setReviewing(null)} onDone={() => { setReviewing(null); reload(); }} />
      )}
    </Page>
  );
}
