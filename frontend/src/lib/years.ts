/**
 * Year of study vs academic session — do not mix these two fields.
 *
 * - Year of study: FE / SE / TE / BE (First–Fourth Year). This lives ONLY
 *   on the student profile. Groups carry no year column, so a group's year
 *   is DERIVED from its members: when every member shares one year, that
 *   is the group's year; mixed or unknown membership yields null.
 * - Academic session: Group.academic_year / Project.academic_year, e.g.
 *   "2026-2027". A calendar session, not a year of study.
 *
 * Year filters on mentor pages filter by year of study (derived), never
 * by the session string.
 */
import type { Group, Project } from "./api";

export const YEAR_ORDER = ["FE", "SE", "TE", "BE"] as const;
export type YearCode = (typeof YEAR_ORDER)[number];

const YEAR_LABELS: Record<string, string> = {
  FE: "First Year",
  SE: "Second Year",
  TE: "Third Year",
  BE: "Fourth Year",
};

/** "Third Year" for TE; unknown codes pass through unchanged, never blank. */
export function yearLabel(code: string | null | undefined): string | null {
  if (!code) return null;
  return YEAR_LABELS[code] || code;
}

/** "Third Year (TE)" for filter dropdowns. */
export function yearLabelWithCode(code: string): string {
  const label = yearLabel(code);
  return label && label !== code ? `${label} (${code})` : code;
}

function distinctYears(codes: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  for (const c of codes) if (c) seen.add(c);
  const ordered = YEAR_ORDER.filter((y) => seen.has(y));
  const extra = [...seen].filter((c) => !(YEAR_ORDER as readonly string[]).includes(c)).sort();
  return [...ordered, ...extra];
}

/** The group's year of study, or null when members are mixed/unknown. */
export function yearOfGroup(group: Pick<Group, "members"> | null | undefined): string | null {
  if (!group) return null;
  const years = distinctYears(group.members.map((m) => m.student_year));
  return years.length === 1 ? years[0] : null;
}

/** A proposal's year of study, derived from its attached members. */
export function yearOfProject(project: Pick<Project, "members"> | null | undefined): string | null {
  if (!project) return null;
  const years = distinctYears(project.members.map((m) => m.student_year));
  return years.length === 1 ? years[0] : null;
}

/** Only the years the mentor actually has groups in, in FE→BE order. */
export function availableYears(groups: Pick<Group, "members">[]): string[] {
  return distinctYears(groups.flatMap((g) => g.members.map((m) => m.student_year)));
}

/** Filter options for a year dropdown: "All Years" plus what exists. */
export function yearFilterOptions(groups: Pick<Group, "members">[]): { value: string; label: string }[] {
  return [
    { value: "ALL", label: "All Years" },
    ...availableYears(groups).map((y) => ({ value: y, label: yearLabelWithCode(y) })),
  ];
}
