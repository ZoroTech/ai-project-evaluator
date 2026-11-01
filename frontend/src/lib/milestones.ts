import type { Milestone } from "./api";

/** Milestones unlock on a fixed 14-week schedule; a phase is expected to be
 * finished before the next phase unlocks. There is no stored deadline — the
 * "expected by" week is derived from the unlock schedule, and the last phase
 * is expected by the end of the semester (week 14). */
export function expectedByWeek(all: Milestone[], index: number): number {
  return index + 1 < all.length ? (all[index + 1].unlocks_at_week ?? 14) : 14;
}

/** A milestone is overdue when it is not completed and the week it was
 * expected by has already passed. */
export function isMilestoneOverdue(m: Milestone, all: Milestone[]): boolean {
  const index = all.findIndex((x) => x.id === m.id);
  if (index < 0 || m.status === "completed") return false;
  return (m.current_week ?? 0) >= expectedByWeek(all, index);
}

export function milestoneProgress(all: Milestone[]): number {
  if (!all.length) return 0;
  return Math.round((all.filter((m) => m.status === "completed").length / all.length) * 100);
}
