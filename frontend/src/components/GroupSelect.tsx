import { get, type Group, type Project } from "../lib/api";
import { yearLabel, yearOfGroup } from "../lib/years";
import { Field, Select, useApi } from "./ui";

/**
 * Shared group picker for mentor pages (Milestones, Documents, Final
 * Evaluation). Mentor pages are group-oriented: the mentor picks a group
 * number, and the page auto-loads that group's approved project — never a
 * project-name dropdown. Groups come role-scoped from the API, so a mentor
 * only ever sees their assigned groups. The approved title (or an
 * "awaiting approval" note) is shown inline so the mentor can tell at a
 * glance which groups have something to manage yet.
 */
export default function GroupSelect({
  value, onChange, label = "Group",
  year,
}: {
  value: number | null;
  onChange: (group: Group | null, approved: Project | null) => void;
  label?: string;
  /** Optional year-of-study filter (FE/SE/TE/BE); null means all years. */
  year?: string | null;
}) {
  const { data, loading } = useApi(() => get<Group[]>("/groups"), []);
  const { data: projects } = useApi(() => get<Project[]>("/projects"), []);
  const groups = (data || []).filter((g) => {
    if (!year) return true;
    // Same single-year derivation as everywhere else: mixed-year groups
    // only appear under All Years.
    return yearOfGroup(g) === year;
  });
  const approvedByGroup = new Map<number, Project>();
  for (const p of projects || []) {
    if (p.status === "approved" && p.group_id != null && !approvedByGroup.has(p.group_id)) {
      approvedByGroup.set(p.group_id, p);
    }
  }
  return (
    <Field label={label}>
      <Select
        value={value ?? ""}
        disabled={loading}
        onChange={(e) => {
          const id = Number(e.target.value);
          const group = groups.find((g) => g.id === id) || null;
          onChange(group, group ? approvedByGroup.get(group.id) || null : null);
        }}
      >
        <option value="">{loading ? "Loading groups…" : groups.length === 0 ? "No groups yet" : "Select a group…"}</option>
        {groups.map((g) => {
          const years = [...new Set(g.members.map((m) => m.student_year).filter(Boolean))];
          const yearText = years.length === 1 ? ` · ${yearLabel(years[0])}` : years.length > 1 ? " · Mixed years" : "";
          const approved = approvedByGroup.get(g.id);
          return (
            <option key={g.id} value={g.id}>
              Group #{g.id} — {g.name}{yearText} · {approved ? approved.title : "awaiting project approval"}
            </option>
          );
        })}
      </Select>
    </Field>
  );
}
