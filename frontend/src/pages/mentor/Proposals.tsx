import { useMemo, useState } from "react";
import MentorProposalDetail from "../../components/MentorProposalDetail";
import ReviewModal from "../../components/ReviewModal";
import { get, type Group, type Project } from "../../lib/api";
import { Badge, Btn, Card, Empty, Field, Input, LoadingOrError, Page, Select, useApi } from "../../components/ui";

const DOMAINS = [
  "Artificial Intelligence & Machine Learning",
  "Web Development",
  "Mobile Application Development",
  "Internet of Things & Embedded Systems",
  "Data Science & Analytics",
  "Cybersecurity & Networks",
  "Other / Interdisciplinary",
];

export default function MentorProposals() {
  const [query, setQuery] = useState("");
  const [groupId, setGroupId] = useState("");
  const [status, setStatus] = useState("");
  const [domain, setDomain] = useState("");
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
    if (status) list = list.filter((p) => p.status === status);
    if (domain) list = list.filter((p) => p.domain === domain);
    list.sort((a, b) => sort === "oldest"
      ? a.created_at.localeCompare(b.created_at)
      : b.created_at.localeCompare(a.created_at));
    return list;
  }, [data, query, groupId, status, domain, sort]);

  const domainsInUse = useMemo(() => {
    const set = new Set(data?.projects.map((p) => p.domain) || []);
    return DOMAINS.filter((d) => set.has(d)).concat([...set].filter((d) => !DOMAINS.includes(d)));
  }, [data]);

  return (
    <Page title="Proposal Reviews" subtitle="Only proposals from groups assigned to you. Approving creates the six milestones and the evaluation rubric automatically, and only one proposal per group can be approved.">
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="Search by title"><Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search proposals…" /></Field>
        <Field label="Group">
          <Select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">All groups</option>
            {data?.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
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
          <div className="flex flex-col gap-4">
            {filtered.map((p) => {
              const g = groupOf(p);
              const leader = p.members.find((m) => m.is_leader);
              return (
                <Card key={p.id}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-display text-base font-semibold text-slate-900">{p.title}</h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {g?.name || "—"} · Leader: {leader?.student_name || "—"} · {p.domain} · Submitted {new Date(p.created_at).toLocaleDateString()}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Team: {p.members.map((m) => m.student_name || `#${m.student_id}`).join(", ") || "—"}
                        {p.similarity_score > 0 ? ` · Archive similarity ${p.similarity_score.toFixed(1)}%` : ""}
                      </p>
                    </div>
                    <Badge value={p.status} />
                  </div>
                  <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-slate-500">{p.description}</p>
                  {p.feedback && (
                    <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
                      <span className="font-medium text-slate-900">Your feedback: </span>{p.feedback}
                    </p>
                  )}
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Btn variant="outline" onClick={() => setDetail(p)}>View details</Btn>
                    <Btn onClick={() => setReviewing(p)}>
                      {p.status === "pending" ? "Review proposal" : "Update review"}
                    </Btn>
                  </div>
                </Card>
              );
            })}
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
