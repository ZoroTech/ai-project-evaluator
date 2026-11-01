/**
 * Demo API router: implements the backend's REST surface over the local
 * demo store. Pages keep calling the same api() client — in Demo Mode the
 * client calls this instead of fetch(), so no page code knows or cares
 * which backend is behind it. Disable Demo Mode and the same pages talk
 * to FastAPI with zero changes.
 *
 * Validation messages mirror the real backend's, so the demo behaves like
 * the product (group caps, batch rules, milestone week locks, score caps).
 */
import { ApiError } from "../api";
import { getDemoState, nextDemoId, updateDemo } from "./store";
import { profileFromStudent, scoreIdea } from "./recommendations";
import type { DemoState, DemoUser } from "./seed";
import type { Evaluation, Group, Milestone, Project } from "../api";

const PHASES = [
  "Requirement Analysis", "Research", "Design",
  "Development", "Testing", "Documentation",
];
const UNLOCK_WEEKS = PHASES.map((_, i) => Math.floor((i * 14) / 6) + 1);
const CURRENT_WEEK = 8;
const RUBRIC: { criterion: string; max_marks: number }[] = [
  { criterion: "Innovation", max_marks: 20 },
  { criterion: "Functionality", max_marks: 25 },
  { criterion: "Code Quality", max_marks: 20 },
  { criterion: "Documentation", max_marks: 15 },
  { criterion: "Testing", max_marks: 10 },
  { criterion: "Presentation", max_marks: 10 },
];
const MAX_TEAM_SIZE = 4;
// Proposals belong to groups: at most 3 per group, exactly one approval
// per group. The old per-student cap is gone; groups are the unit.
const MAX_PROPOSALS_PER_GROUP = 3;
const HIGH_SIMILARITY_THRESHOLD = 70;
// Fixed domain dropdown for new proposals — same strings as the backend.
const PROJECT_DOMAINS = [
  "Artificial Intelligence & Machine Learning",
  "Web Development",
  "Mobile Application Development",
  "Internet of Things & Embedded Systems",
  "Data Science & Analytics",
  "Cybersecurity & Networks",
  "Other / Interdisciplinary",
];

function err(status: number, message: string): never {
  throw new ApiError(status, message);
}

export function demoTokenFor(userId: number): string {
  return `demo-token-${userId}-${Math.random().toString(36).slice(2, 10)}`;
}

function userIdFromToken(token: string | null): number | null {
  if (!token || !token.startsWith("demo-token-")) return null;
  const id = Number(token.split("-")[2]);
  return Number.isFinite(id) ? id : null;
}

function requireUser(state: DemoState, token: string | null): DemoUser {
  const id = userIdFromToken(token);
  const user = id === null ? undefined : state.users.find((u) => u.id === id);
  if (!user || !user.is_active) err(401, "Could not validate credentials");
  return user as DemoUser;
}

function requireRole(user: DemoUser, ...roles: string[]) {
  if (!roles.includes(user.role)) err(403, `This action requires one of roles: ${roles.join(", ")}`);
}

function studentOf(state: DemoState, userId: number) {
  return state.students.find((s) => s.user.id === userId);
}

function teacherOf(state: DemoState, userId: number) {
  return state.teachers.find((t) => t.user.id === userId);
}

function projectOr404(state: DemoState, id: number): Project {
  const p = state.projects.find((x) => x.id === id);
  if (!p) err(404, "Project not found");
  return p as Project;
}

function groupOr404(state: DemoState, id: number): Group {
  const g = state.groups.find((x) => x.id === id);
  if (!g) err(404, "Group not found");
  return g as Group;
}

/** Validate a catalogue idea payload (mirrors backend pydantic rules). */
function validateIdeaPayload(b: Record<string, unknown>, partial: boolean) {
  const YEARS = ["FE", "SE", "TE", "BE"];
  const LEVELS = ["Beginner", "Intermediate", "Advanced"];
  if (!partial) {
    if (!b.title || !b.description || !b.domain) err(400, "Title, description and domain are required");
  }
  if (b.domain !== undefined && !PROJECT_DOMAINS.includes(b.domain as string)) err(400, "Domain must be one of the fixed domain list");
  if (b.difficulty !== undefined && !LEVELS.includes(b.difficulty as string)) err(400, "Difficulty must be Beginner, Intermediate or Advanced");
  if (b.suggested_years !== undefined) {
    const bad = ((b.suggested_years as string[]) || []).filter((y) => !YEARS.includes(y));
    if (bad.length) err(400, `Suggested years must be a subset of FE/SE/TE/BE, got: ${bad.join(", ")}`);
  }
}

// ---- Mentor redesign helpers ----

/** A member's year of study: the member row's own value, falling back to
 * the student profile (pre-redesign persisted states lack member rows). */
function memberYear(state: DemoState, m: { student_id: number; student_year?: string | null }): string | null {
  if (m.student_year) return m.student_year;
  return state.students.find((s) => s.id === m.student_id)?.year ?? null;
}

/** A group's year of study: the single year shared by all members, or
 * null when members are mixed/unknown. Groups carry no year column — the
 * year lives on students — so this is derived, never stored on the group. */
function groupYearOf(state: DemoState, group: Group): string | null {
  const years = [...new Set(group.members.map((m) => memberYear(state, m)).filter(Boolean))] as string[];
  return years.length === 1 ? years[0] : null;
}

function projectYearOf(state: DemoState, project: Project): string | null {
  const years = [...new Set(project.members.map((m) => memberYear(state, m)).filter(Boolean))] as string[];
  if (years.length === 1) return years[0];
  const group = project.group_id ? state.groups.find((g) => g.id === project.group_id) : undefined;
  return group ? groupYearOf(state, group) : null;
}

/** Decline and reject require a reason (mirrors the backend rule). */
function validateReviewFeedback(status: string, feedback: string | null | undefined): string | null {
  const text = (feedback || "").trim();
  if ((status === "declined" || status === "rejected") && !text) {
    err(400, "Declining or rejecting a proposal requires feedback explaining why");
  }
  return text || null;
}

const FINAL_EVAL_CRITERIA = [
  "Problem Definition", "Innovation", "Technical Implementation",
  "Functionality", "Complexity", "Documentation", "Presentation",
];
const FINAL_EVAL_TOTAL = 70;

/** Recompute a final evaluation's totals from its scores on every read,
 * so stored totals can never drift from the scores. */
function finalEvalOut(ev: {
  id: number; project_id: number; teacher_id: number; status: string;
  overall_remarks?: string | null; submitted_at?: string | null;
  created_at: string; updated_at: string;
  scores: { criterion: string; score?: number | null }[];
}) {
  const total = ev.scores.reduce((s, x) => s + (x.score || 0), 0);
  return {
    ...ev,
    total,
    percent: Math.round((100 * total) / FINAL_EVAL_TOTAL * 10) / 10,
    total_max: FINAL_EVAL_TOTAL,
  };
}

function canAccessProjectDemo(state: DemoState, me: DemoUser, project: Project): boolean {
  if (me.role === "admin" || me.role === "coordinator") return true;
  if (me.role === "teacher") {
    const tp = teacherOf(state, me.id);
    return !!tp && tp.id === project.teacher_id;
  }
  if (me.role === "student") {
    const sp = studentOf(state, me.id);
    if (!sp) return false;
    if (project.members.some((mm) => mm.student_id === sp.id)) return true;
    const g = state.groups.find((x) => x.id === project.group_id);
    return !!g && g.members.some((mm) => mm.student_id === sp.id);
  }
  return false;
}

function notify(state: DemoState, userIds: number[], title: string, body: string, kind: string, projectId?: number | null) {
  const seen = new Set<number>();
  userIds.forEach((uid) => {
    if (!uid || seen.has(uid)) return;
    seen.add(uid);
    state.notifications.unshift({
      id: nextDemoId(state), user_id: uid, title, body, kind,
      related_project_id: projectId ?? null, is_read: false,
      created_at: new Date().toISOString(),
    });
  });
}

function notifyProjectMembers(state: DemoState, project: Project, title: string, body: string, kind: string) {
  const userIds = project.members.map((m) => {
    const s = state.students.find((x) => x.id === m.student_id);
    return s ? s.user.id : 0;
  });
  notify(state, userIds, title, body, kind, project.id);
}

function validateGroupSize(count: number) {
  if (count > MAX_TEAM_SIZE) err(400, `Groups are capped at ${MAX_TEAM_SIZE} students (got ${count})`);
}

function validateSameBatch(state: DemoState, studentIds: number[]) {
  const batches = new Set(
    studentIds.map((id) => state.students.find((s) => s.id === id)?.batch).filter(Boolean),
  );
  if (batches.size > 1) err(400, `Group members must belong to the same batch (found: ${[...batches].join(", ")})`);
}

function inOtherLiveGroup(state: DemoState, studentId: number, excludeGroupId?: number): boolean {
  return state.groups.some((g) =>
    g.id !== excludeGroupId &&
    ["draft", "needs_review", "active"].includes(g.status) &&
    g.members.some((m) => m.student_id === studentId),
  );
}

function progressOf(state: DemoState, projectId: number) {
  const ms = state.milestones[projectId] || [];
  const completed = ms.filter((m) => m.status === "completed").length;
  return {
    project_id: projectId,
    progress_percent: ms.length ? Math.round((100 * completed) / ms.length * 10) / 10 : 0,
    total_milestones: ms.length, completed,
  };
}

function aiReviewFor(state: DemoState, project: Project) {
  const progress = progressOf(state, project.id);
  const ms = state.milestones[project.id] || [];
  const strengths: string[] = [];
  const improvements: string[] = [];
  if (project.description.length > 300) strengths.push("Description is detailed in length");
  else improvements.push("Description could use more technical detail");
  if (progress.progress_percent >= 50) strengths.push("On track with more than half of milestones complete");
  else if (progress.progress_percent > 0) improvements.push("Progress is early - prioritize the next milestone");
  else improvements.push("No milestones completed yet");
  if (!ms.length) improvements.push("No roadmap yet - this appears before approval seeds it");
  if (!strengths.length) strengths.push("Project has been proposed and is in the pipeline");
  if (!improvements.length) improvements.push("Keep milestone updates current as work continues");
  return {
    summary: `"${project.title}" is ${progress.progress_percent}% through its milestones. This is a demo-mode summary based on tracked progress and proposal completeness only - no code has been analyzed.`,
    strengths: strengths.slice(0, 3), improvements: improvements.slice(0, 3),
    health_score: Math.min(100, progress.progress_percent), source: "heuristic",
  };
}

function tokenize(text: string): string[] {
  const stop = new Set(["a", "an", "the", "and", "or", "of", "to", "for", "with", "using", "based", "system", "app", "project"]);
  return text.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !stop.has(w));
}

/** Demo login: checks the demo store. Demo accounts use Demo@123. */
export function demoLogin(email: string, password: string) {
  const state = getDemoState();
  const user = state.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
  if (!user || user.password !== password) err(401, "Incorrect email or password");
  if (!user.is_active) err(403, "This account has been deactivated");
  return { access_token: demoTokenFor(user.id), role: user.role, user_id: user.id, full_name: user.full_name };
}

/** Demo registration: creates a local account (no domain restriction, no email). */
export function demoRegister(payload: Record<string, unknown>) {
  const email = String(payload.email || "").toLowerCase();
  if (!email.includes("@")) err(400, "Enter a valid email address");
  if (String(payload.password || "").length < 8) err(400, "Password must be at least 8 characters");
  const state = getDemoState();
  if (state.users.some((u) => u.email.toLowerCase() === email)) err(400, "An account with this email already exists");
  let role = String(payload.role || "student");
  if (email === "admin@demo.com") role = "admin";
  else if (email === "coordinator@demo.com") role = "coordinator";
  else if (role === "coordinator" || role === "admin") role = "student";
  // Student self-registration is disabled (mirrors the backend): the admin
  // creates student accounts and students log in with college credentials.
  // Checked against the effective role, so a coordinator-role payload
  // cannot slip through the downgrade and mint a student account.
  if (role === "student") {
    err(400, "Student accounts are created by the admin. Use the credentials provided by your college.");
  }

  let created: DemoUser | null = null;
  updateDemo((draft) => {
    const id = nextDemoId(draft);
    created = {
      id, email, full_name: String(payload.full_name || "Demo User"), role: role as never,
      email_verified: true, is_active: true, password: String(payload.password),
    };
    draft.users.push(created as DemoUser);
    if (role === "student") {
      draft.students.push({
        id: nextDemoId(draft), roll_number: String(payload.roll_number || ""),
        branch: String(payload.branch || ""), year: String(payload.year || ""),
        division: String(payload.division || ""), batch: String(payload.batch || ""),
        skills: [], interests: [], github_url: null, user: created as DemoUser,
      });
    } else if (role === "teacher") {
      draft.teachers.push({
        id: nextDemoId(draft), department: String(payload.department || ""),
        user: created as DemoUser,
      });
    }
  });
  const user = created as unknown as DemoUser;
  return { access_token: demoTokenFor(user.id), role: user.role, user_id: user.id, full_name: user.full_name };
}

type Params = Record<string, string>;

function match(pattern: string, path: string): Params | null {
  const pp = pattern.split("/").filter(Boolean);
  const ap = path.split("/").filter(Boolean);
  if (pp.length !== ap.length) return null;
  const params: Params = {};
  for (let i = 0; i < pp.length; i++) {
    if (pp[i].startsWith(":")) params[pp[i].slice(1)] = decodeURIComponent(ap[i]);
    else if (pp[i] !== ap[i]) return null;
  }
  return params;
}

const num = (v: string | undefined) => (v === undefined ? NaN : Number(v));

export async function demoRequest(
  method: string, fullPath: string, body: unknown, form: FormData | undefined,
  token: string | null,
): Promise<unknown> {
  const [pathname, queryString] = fullPath.split("?");
  const q = new URLSearchParams(queryString || "");
  const path = pathname.replace(/\/$/, "") || "/";
  const m = method.toUpperCase();

  // ---- Auth (registration / password flows) ----
  if (m === "POST" && path === "/auth/register") return demoRegister((body || {}) as Record<string, unknown>);
  if (m === "POST" && path === "/auth/forgot-password") return { message: "Password reset is handled by your administrator. Sample accounts are already verified — sign in with your college credentials." };
  if (m === "POST" && path === "/auth/request-verification") return { message: "Sample accounts are already verified." };
  if (m === "POST" && path === "/auth/reset-password") return { message: "Password reset is handled by your administrator. Sign in with your college credentials." };
  if (m === "POST" && path === "/auth/verify-email") return { message: "Sample accounts are already verified. Sign in with your college credentials." };

  // Public gallery needs no token. Like the live backend, it returns
  // approved projects; ?is_historical=true restricts it to the past-year
  // archive, which is what the student Projects page uses.
  if (m === "GET" && path === "/projects/gallery") {
    const state = getDemoState();
    let list = state.projects.filter((p) => p.status === "approved");
    if (q.get("is_historical") === "true") list = list.filter((p) => p.is_historical);
    if (q.get("is_historical") === "false") list = list.filter((p) => !p.is_historical);
    return list;
  }

  const state = getDemoState();
  const me = requireUser(state, token);

  // ---- Students ----
  if (m === "GET" && path === "/students/me") {
    requireRole(me, "student");
    const p = studentOf(state, me.id);
    if (!p) err(404, "Student profile not found");
    return p;
  }
  if (m === "PUT" && path === "/students/me") {
    requireRole(me, "student");
    const b = (body || {}) as Record<string, unknown>;
    let out: unknown = null;
    updateDemo((draft) => {
      const p = draft.students.find((s) => s.user.id === me.id);
      if (!p) err(404, "Student profile not found");
      if (b.skills !== undefined) p.skills = b.skills as string[];
      if (b.interests !== undefined) p.interests = b.interests as string[];
      if (b.github_url !== undefined) p.github_url = b.github_url as string | null;
      if (b.branch !== undefined) p.branch = b.branch as string;
      // Year lock (mirrors backend): a student cannot change their own
      // registered year — the field is silently ignored here.
      if (b.division !== undefined) p.division = b.division as string;
      if (b.batch !== undefined) p.batch = b.batch as string;
      if (b.roll_number !== undefined) p.roll_number = b.roll_number as string;
      if (b.preferred_domains !== undefined) p.preferred_domains = b.preferred_domains as string[];
      if (b.experience_level !== undefined) p.experience_level = b.experience_level as string | null;
      if (b.preferred_technologies !== undefined) p.preferred_technologies = b.preferred_technologies as string[];
      out = p;
    });
    return out;
  }
  if (m === "GET" && path === "/students") {
    requireRole(me, "admin", "coordinator");
    let list = state.students;
    if (q.get("year")) list = list.filter((s) => s.year === q.get("year"));
    if (q.get("branch")) list = list.filter((s) => s.branch === q.get("branch"));
    if (q.get("division")) list = list.filter((s) => s.division === q.get("division"));
    if (q.get("batch")) list = list.filter((s) => s.batch === q.get("batch"));
    const search = (q.get("search") || "").toLowerCase();
    if (search) list = list.filter((s) => `${s.user.full_name} ${s.user.email} ${s.roll_number}`.toLowerCase().includes(search));
    return list;
  }
  if (m === "GET" && path === "/students/ungrouped") {
    requireRole(me, "admin", "coordinator");
    const grouped = new Set<number>();
    state.groups.forEach((g) => {
      if (["draft", "needs_review", "active"].includes(g.status)) g.members.forEach((x) => grouped.add(x.student_id));
    });
    return state.students.filter((s) => !grouped.has(s.id));
  }

  // ---- Teachers ----
  if (m === "GET" && path === "/teachers") {
    // Archive teacher (id 7) is an internal placeholder, not a real mentor.
    return state.teachers.filter((t) => t.id !== 7);
  }
  if (m === "POST" && path === "/teachers") {
    requireRole(me, "admin");
    const b = (body || {}) as Record<string, unknown>;
    if (!String(b.email || "").includes("@")) err(400, "Enter a valid email address");
    if (String(b.password || "").length < 8) err(400, "Password must be at least 8 characters");
    if (state.users.some((u) => u.email.toLowerCase() === String(b.email).toLowerCase())) err(400, "An account with this email already exists");
    let out: unknown = null;
    updateDemo((draft) => {
      const user: DemoUser = {
        id: nextDemoId(draft), email: String(b.email), full_name: String(b.full_name || "Faculty Member"),
        role: "teacher", email_verified: true, is_active: true, password: String(b.password),
      };
      draft.users.push(user);
      // Single-department project: every faculty member is Computer Engineering.
      const t = { id: nextDemoId(draft), department: "Computer Engineering", user };
      draft.teachers.push(t);
      out = t;
    });
    return out;
  }
  let p: Params | null;
  if (m === "PUT" && (p = match("/teachers/:id", path))) {
    requireRole(me, "admin");
    const b = (body || {}) as Record<string, unknown>;
    let out: unknown = null;
    updateDemo((draft) => {
      const t = draft.teachers.find((x) => x.id === num(p!.id));
      if (!t) err(404, "Faculty not found");
      // Single-department project: department is fixed, not editable.
      t.department = "Computer Engineering";
      out = t;
    });
    return out;
  }

  // ---- Projects ----
  if (m === "GET" && path === "/projects") {
    let list = state.projects.filter((x) => !x.is_historical);
    if (me.role === "student") {
      const sp = studentOf(state, me.id);
      // Group proposals are visible to every group member, whether or not
      // they have a member row (mirrors the backend's member-OR-group filter).
      const myGroupIds = new Set(state.groups
        .filter((g) => g.members.some((mm) => mm.student_id === sp?.id))
        .map((g) => g.id));
      list = list.filter((x) => x.members.some((mm) => mm.student_id === sp?.id)
        || (x.group_id !== undefined && x.group_id !== null && myGroupIds.has(x.group_id)));
    } else if (me.role === "teacher") {
      const tp = teacherOf(state, me.id);
      list = list.filter((x) => x.teacher_id === tp?.id);
    }
    if (q.get("status")) list = list.filter((x) => x.status === q.get("status"));
    if (q.get("domain")) list = list.filter((x) => x.domain === q.get("domain"));
    if (q.get("group_id")) list = list.filter((x) => String(x.group_id) === q.get("group_id"));
    // Year of study (derived from members) — NOT the academic session.
    if (q.get("year_of_study")) list = list.filter((x) => projectYearOf(state, x) === q.get("year_of_study"));
    return list;
  }
  if (m === "POST" && path === "/projects") {
    requireRole(me, "student");
    const b = (body || {}) as Record<string, unknown>;
    const sp = studentOf(state, me.id);
    if (!sp) err(404, "Student profile not found");
    // Group-based submission (mirrors the backend): only the group leader
    // submits, for the whole coordinator-created group. Members and mentor
    // come from the group — the payload carries no mentor or member choice.
    const group = state.groups
      .filter((g) => g.members.some((mm) => mm.student_id === sp.id) && g.status !== "archived")
      .sort((a, b2) => (b2.created_at || "").localeCompare(a.created_at || ""))[0];
    if (!group) err(400, "You are not assigned to a group yet. The project coordinator creates groups and assigns mentors.");
    const myMembership = group.members.find((mm) => mm.student_id === sp.id);
    if (!myMembership?.is_leader) {
      const leader = group.members.find((mm) => mm.is_leader);
      err(403, `Only the group leader can submit proposals for this group`
        + (leader ? ` (the leader is ${leader.student_name}).` : "."));
    }
    if (group.mentor_id === null || group.mentor_id === undefined) err(400, "Your group has no assigned mentor yet. Ask the project coordinator to assign one.");
    const teacher = state.teachers.find((t) => t.id === group.mentor_id);
    if (!teacher || teacher.id === 7) err(400, "Your group's assigned mentor is not available");
    if (!PROJECT_DOMAINS.includes(String(b.domain))) err(400, `Domain must be one of: ${PROJECT_DOMAINS.join(", ")}`);
    const approved = state.projects.find((x) => x.group_id === group.id && x.status === "approved");
    if (approved) err(400, `Your group already has an approved proposal ('${approved.title}'). No further submissions are allowed.`);
    const submitted = state.projects.filter((x) => x.group_id === group.id && x.status !== "rejected").length;
    if (submitted >= MAX_PROPOSALS_PER_GROUP) err(400, `Your group has already submitted the maximum of ${MAX_PROPOSALS_PER_GROUP} proposals`);
    let out: unknown = null;
    updateDemo((draft) => {
      const id = nextDemoId(draft);
      const g = draft.groups.find((x) => x.id === group.id)!;
      const members = g.members.map((mm) => ({
        student_id: mm.student_id, is_leader: mm.is_leader, student_name: mm.student_name,
        student_year: mm.student_year ?? null, roll_number: mm.roll_number ?? null,
        branch: mm.branch ?? null, division: mm.division ?? null,
      }));
      const proj: Project = {
        id, title: String(b.title), description: String(b.description), domain: String(b.domain),
        problem_statement: (b.problem_statement as string) || null,
        proposed_solution: (b.proposed_solution as string) || null,
        technologies: (b.technologies as string) || null,
        expected_outcomes: (b.expected_outcomes as string) || null,
        status: "pending", feedback: null, similarity_score: 0,
        group_id: g.id,
        teacher_id: teacher.id, teacher_name: teacher.user.full_name,
        team_name: g.name, academic_year: g.academic_year,
        semester: (g as Group & { semester?: string }).semester || null,
        division: g.division, batch: g.batch, source: "proposal", is_historical: false,
        created_at: new Date().toISOString(), reviewed_at: null, members,
      };
      draft.projects.push(proj);
      out = proj;
      notify(draft, [teacher.user.id], "New proposal awaiting review", `"${proj.title}" was submitted by group ${g.name}.`, "review", id);
    });
    return out;
  }
  if (m === "POST" && path === "/projects/similarity-check") {
    requireRole(me, "student");
    const b = (body || {}) as Record<string, unknown>;
    // Draft comparison only: never submits, never changes a status, never
    // rejects. Scores reuse the demo's word-overlap math (the live backend
    // uses TF-IDF cosine, or embeddings when configured).
    const mine = new Set(tokenize(`${String(b.title || "")} ${String(b.description || "")}`));
    const ranked = state.projects
      .filter((x) => x.status === "approved" && x.is_historical)
      .map((x) => {
        const theirs = new Set(tokenize(`${x.title} ${x.description}`));
        const overlap = [...mine].filter((w) => theirs.has(w)).length;
        return {
          project_id: x.id, title: x.title, domain: x.domain,
          academic_year: x.academic_year, semester: (x as Project & { semester?: string }).semester || null,
          description_similarity: Math.round((100 * overlap) / Math.max(1, mine.size) * 10) / 10,
          source: "similarity",
        };
      })
      .filter((r) => r.description_similarity > 0)
      .sort((a, b2) => b2.description_similarity - a.description_similarity)
      .slice(0, 3);
    const warning = ranked.length && ranked[0].description_similarity >= HIGH_SIMILARITY_THRESHOLD
      ? `High similarity (${ranked[0].description_similarity}%) with '${ranked[0].title}'. This does not reject your proposal — the mentor evaluates it — but consider narrowing the scope to a feature the existing project doesn't cover.`
      : null;
    const suggestions: string[] = [];
    if (warning) suggestions.push(`Your proposal is very close to '${ranked[0].title}' — narrow the scope to a feature it doesn't cover, or pick a different problem.`);
    for (const r of ranked) {
      suggestions.push(`Related work: '${r.title}' (${r.domain}${r.academic_year ? `, ${r.academic_year}` : ""}) — explain how your proposal differs from it.`);
    }
    if (!ranked.length) suggestions.push("No close historical match found — your topic looks original against the archive.");
    return { results: ranked, warning, suggestions: suggestions.slice(0, 3), suggestions_source: "rule" };
  }
  if (m === "GET" && (p = match("/projects/:id/reviews", path))) {
    const proj = projectOr404(state, num(p.id));
    if (!canAccessProjectDemo(state, me, proj)) err(403, "You cannot view reviews for this project");
    return [...(state.proposalReviews || [])]
      .filter((r) => r.project_id === proj.id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
  }
  // Final evaluations. The list route MUST come before the /projects/:id
  // matcher below, or "final-evaluations" would be read as a project id.
  if (m === "GET" && path === "/projects/final-evaluations") {
    let list = state.finalEvaluations || [];
    if (me.role === "teacher") {
      const tp = teacherOf(state, me.id);
      list = list.filter((e) => e.teacher_id === tp?.id);
    }
    return [...list]
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((e) => finalEvalOut(e));
  }
  if (m === "GET" && (p = match("/projects/:id/final-evaluation", path))) {
    const proj = projectOr404(state, num(p.id));
    if (!canAccessProjectDemo(state, me, proj)) err(403, "You cannot view the final evaluation for this project");
    const ev = (state.finalEvaluations || []).find((e) => e.project_id === proj.id);
    return {
      criteria: FINAL_EVAL_CRITERIA, score_min: 1, score_max: 10,
      total_max: FINAL_EVAL_TOTAL, evaluation: ev ? finalEvalOut(ev) : null,
    };
  }
  if (m === "PUT" && (p = match("/projects/:id/final-evaluation", path))) {
    requireRole(me, "teacher", "admin");
    const b = (body || {}) as Record<string, unknown>;
    const proj = projectOr404(state, num(p.id));
    // Only the assigned mentor (admin exempt) and only approved projects.
    if (me.role === "teacher") {
      const tp = teacherOf(state, me.id);
      if (!tp || tp.id !== proj.teacher_id) err(403, "Only the assigned mentor can evaluate this project");
    }
    if (proj.status !== "approved") err(400, "Final evaluation is only available once a proposal is approved");
    const scores = (b.scores || {}) as Record<string, number | null>;
    for (const [name, value] of Object.entries(scores)) {
      if (!FINAL_EVAL_CRITERIA.includes(name)) err(400, `Unknown evaluation criterion: ${name}`);
      if (value !== null && value !== undefined && (Number.isNaN(Number(value)) || Number(value) < 1 || Number(value) > 10)) {
        err(400, `Score for '${name}' must be between 1 and 10`);
      }
    }
    let out: unknown = null;
    updateDemo((draft) => {
      draft.finalEvaluations = draft.finalEvaluations || [];
      let ev = draft.finalEvaluations.find((e) => e.project_id === proj.id);
      if (!ev) {
        ev = {
          id: nextDemoId(draft), project_id: proj.id, teacher_id: proj.teacher_id, status: "draft",
          overall_remarks: null, submitted_at: null, created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(), scores: [], total: 0, percent: 0, total_max: FINAL_EVAL_TOTAL,
        };
        draft.finalEvaluations.push(ev);
      }
      for (const [name, value] of Object.entries(scores)) {
        const row = ev.scores.find((s) => s.criterion === name);
        if (value === null || value === undefined) {
          if (row) ev.scores = ev.scores.filter((s) => s.criterion !== name);
        } else if (row) row.score = Number(value);
        else ev.scores.push({ criterion: name, score: Number(value) });
      }
      if (b.overall_remarks !== undefined) ev.overall_remarks = (b.overall_remarks as string) || null;
      if (b.submit || ev.status === "submitted") {
        ev.status = "submitted";
        ev.submitted_at = new Date().toISOString();
      } else {
        ev.status = "draft";
      }
      ev.updated_at = new Date().toISOString();
      out = finalEvalOut(ev);
    });
    return out;
  }
  if (m === "GET" && (p = match("/projects/:id", path))) {
    return projectOr404(state, num(p.id));
  }
  if (m === "PUT" && (p = match("/projects/:id", path))) {
    requireRole(me, "student");
    const b = (body || {}) as Record<string, unknown>;
    const sp = studentOf(state, me.id);
    let out: unknown = null;
    updateDemo((draft) => {
      const proj = draft.projects.find((x) => x.id === num(p!.id));
      if (!proj) err(404, "Project not found");
      if (!proj.members.some((mm) => mm.student_id === sp?.id)) err(403, "You are not part of this project team");
      // Only the group leader edits proposals (legacy rows without a group
      // fall back to the project team's leader flag).
      const group = proj.group_id ? draft.groups.find((g) => g.id === proj.group_id) : undefined;
      const isLeader = group
        ? group.members.some((mm) => mm.student_id === sp?.id && mm.is_leader)
        : proj.members.some((mm) => mm.student_id === sp?.id && mm.is_leader);
      if (!isLeader) err(403, "Only the group leader can edit proposals");
      if (proj.status !== "declined") err(400, "Only declined proposals can be resubmitted");
      if (proj.group_id && draft.projects.some((x) => x.group_id === proj.group_id && x.status === "approved")) {
        err(400, "Your group already has an approved proposal; a declined one cannot be resubmitted");
      }
      if (b.title !== undefined) proj.title = b.title as string;
      if (b.description !== undefined) proj.description = b.description as string;
      if (b.domain !== undefined) {
        if (!PROJECT_DOMAINS.includes(String(b.domain))) err(400, `Domain must be one of: ${PROJECT_DOMAINS.join(", ")}`);
        proj.domain = b.domain as string;
      }
      // Detail fields update only when sent (mirrors the backend).
      for (const f of ["problem_statement", "proposed_solution", "technologies", "expected_outcomes"] as const) {
        if (b[f] !== undefined) (proj as unknown as Record<string, unknown>)[f] = (b[f] as string) || null;
      }
      // Resubmission clears the row's feedback — snapshot it into the
      // preserved history first, unless a row already records it (the
      // normal decline flow already appended one).
      if (proj.feedback) {
        const prior = (draft.proposalReviews || []).find((r) =>
          r.project_id === proj.id && r.status === "declined" && r.feedback === proj.feedback);
        if (!prior) {
          draft.proposalReviews = draft.proposalReviews || [];
          draft.proposalReviews.push({
            id: nextDemoId(draft), project_id: proj.id, reviewer_id: null, reviewer_name: null,
            status: "declined", feedback: proj.feedback, created_at: new Date().toISOString(),
          });
        }
      }
      proj.status = "pending"; proj.feedback = null;
      out = proj;
      notify(draft, [draft.teachers.find((x) => x.id === proj.teacher_id)?.user.id || 0], "Proposal resubmitted", `"${proj.title}" was edited and resubmitted for review.`, "review", proj.id);
    });
    return out;
  }
  if (m === "POST" && (p = match("/projects/:id/review", path))) {
    requireRole(me, "teacher", "admin");
    const b = (body || {}) as Record<string, unknown>;
    const tp = teacherOf(state, me.id);
    let out: unknown = null;
    updateDemo((draft) => {
      const proj = draft.projects.find((x) => x.id === num(p!.id));
      if (!proj) err(404, "Project not found");
      if (me.role === "teacher" && proj.teacher_id !== tp?.id) err(403, "You can only review your own projects");
      // Terminal states cannot be re-reviewed; declined comes back via
      // resubmission. Approval is exclusive per group: approving one
      // proposal closes the group's other pending ones as not_selected.
      if (["approved", "rejected", "not_selected"].includes(proj.status)) {
        err(400, `This proposal is already ${proj.status} and cannot be re-reviewed`);
      }
      // Accept both shapes: the live ReviewModal posts {status}, older
      // callers post {action}. (Previously the {status} shape fell through
      // to "rejected" in Demo Mode — every UI review rejected the proposal.)
      const action = b.action as string | undefined
        || (b.status === "approved" ? "approve"
          : b.status === "declined" ? "decline"
          : b.status === "under_review" ? "under_review" : "reject");
      const nextStatus = action === "approve" ? "approved"
        : action === "decline" ? "declined"
        : action === "under_review" ? "under_review" : "rejected";
      // Decline and reject require feedback (mirrors the backend).
      const feedback = validateReviewFeedback(nextStatus, b.feedback as string | null);
      if (nextStatus === "approved" && proj.group_id) {
        const existing = draft.projects.find((x) => x.group_id === proj.group_id && x.status === "approved" && x.id !== proj.id);
        if (existing) err(400, `Another proposal from this group ('${existing.title}') is already approved`);
        for (const other of draft.projects.filter((x) => x.group_id === proj.group_id && x.id !== proj.id && ["pending", "under_review"].includes(x.status))) {
          other.status = "not_selected";
          other.feedback = "Not selected — another proposal from your group was approved.";
          other.reviewed_at = new Date().toISOString();
          draft.proposalReviews = draft.proposalReviews || [];
          draft.proposalReviews.push({
            id: nextDemoId(draft), project_id: other.id, reviewer_id: me.id, reviewer_name: me.full_name,
            status: "not_selected", feedback: other.feedback, created_at: new Date().toISOString(),
          });
          notifyProjectMembers(draft, other, `Project '${other.title}' not selected`, "Another proposal from your group was approved, so this one is closed.", "review");
        }
      }
      proj.status = nextStatus;
      proj.feedback = feedback;
      proj.reviewed_at = new Date().toISOString();
      // The project row keeps only the latest feedback — every decision is
      // appended to the preserved history first.
      draft.proposalReviews = draft.proposalReviews || [];
      draft.proposalReviews.push({
        id: nextDemoId(draft), project_id: proj.id, reviewer_id: me.id, reviewer_name: me.full_name,
        status: nextStatus, feedback, created_at: new Date().toISOString(),
      });
      if (proj.status === "approved" && !(draft.milestones[proj.id] || []).length) {
        draft.milestones[proj.id] = PHASES.map((phase, pi) => ({
          id: nextDemoId(draft), project_id: proj.id, phase, order_index: pi,
          status: "not_started", notes: null, updated_at: new Date().toISOString(),
          unlocks_at_week: UNLOCK_WEEKS[pi], current_week: CURRENT_WEEK,
        }));
        draft.evaluations[proj.id] = RUBRIC.map((r) => ({
          id: nextDemoId(draft), project_id: proj.id, criterion: r.criterion, max_marks: r.max_marks,
          ai_suggested_score: null, teacher_score: null, comments: null,
        }));
      }
      out = proj;
      notifyProjectMembers(draft, proj, `Project '${proj.title}' ${proj.status}`, proj.feedback || `Your proposal was ${proj.status}.`, "review");
    });
    return out;
  }
  if (m === "POST" && (p = match("/projects/:id/members", path))) {
    // Students cannot add team members: teams come from coordinator-created
    // groups. Only coordinators and admins manage project teams now.
    requireRole(me, "coordinator", "admin");
    const b = (body || {}) as Record<string, unknown>;
    let out: unknown = null;
    updateDemo((draft) => {
      const proj = draft.projects.find((x) => x.id === num(p!.id));
      if (!proj) err(404, "Project not found");
      const sid = num(String(b.student_id));
      if (proj.members.length >= MAX_TEAM_SIZE) err(400, "Team is already at the maximum of 4 members");
      if (proj.members.some((mm) => mm.student_id === sid)) err(400, "Student is already on the team");
      const s = draft.students.find((x) => x.id === sid);
      if (!s) err(404, "Student not found");
      if (s.batch !== proj.batch) err(400, "Team members must belong to the same batch");
      proj.members.push({ student_id: sid, is_leader: false, student_name: s.user.full_name });
      out = proj;
    });
    return out;
  }
  if (m === "DELETE" && (p = match("/projects/:id/members/:sid", path))) {
    // Students cannot remove team members (see above).
    requireRole(me, "coordinator", "admin");
    let out: unknown = null;
    updateDemo((draft) => {
      const proj = draft.projects.find((x) => x.id === num(p!.id));
      if (!proj) err(404, "Project not found");
      const target = proj.members.find((mm) => mm.student_id === num(p!.sid));
      if (!target) err(404, "Team member not found");
      proj.members = proj.members.filter((mm) => mm.student_id !== num(p!.sid));
      out = proj;
    });
    return out;
  }
  if (m === "POST" && (p = match("/projects/:id/members/:sid/move", path))) {
    requireRole(me, "admin", "coordinator");
    const b = (body || {}) as Record<string, unknown>;
    let out: unknown = null;
    updateDemo((draft) => {
      const from = draft.projects.find((x) => x.id === num(p!.id));
      const to = draft.projects.find((x) => x.id === num(String(b.target_project_id)));
      if (!from || !to) err(404, "Project not found");
      const member = from.members.find((mm) => mm.student_id === num(p!.sid));
      if (!member) err(404, "Team member not found in source project");
      if (member.is_leader) err(400, "The team leader cannot be moved");
      if (to.members.length >= MAX_TEAM_SIZE) err(400, "Destination team is already at 4 members");
      if (to.members.some((mm) => mm.student_id === num(p!.sid))) err(400, "Student is already on the destination team");
      const s = draft.students.find((x) => x.id === num(p!.sid));
      if (s && to.batch && s.batch !== to.batch) err(400, "Team members must belong to the same batch");
      from.members = from.members.filter((mm) => mm.student_id !== num(p!.sid));
      to.members.push(member);
      out = to;
    });
    return out;
  }
  if (m === "PUT" && (p = match("/projects/:id/leader", path))) {
    requireRole(me, "admin", "coordinator");
    const b = (body || {}) as Record<string, unknown>;
    let out: unknown = null;
    updateDemo((draft) => {
      const proj = draft.projects.find((x) => x.id === num(p!.id));
      if (!proj) err(404, "Project not found");
      const sid = num(String(b.student_id));
      if (!proj.members.some((mm) => mm.student_id === sid)) err(404, "Student is not on this team");
      proj.members.forEach((mm) => { mm.is_leader = mm.student_id === sid; });
      out = proj;
    });
    return out;
  }
  if (m === "PUT" && (p = match("/projects/:id/team-name", path))) {
    requireRole(me, "admin", "coordinator");
    const b = (body || {}) as Record<string, unknown>;
    let out: unknown = null;
    updateDemo((draft) => {
      const proj = draft.projects.find((x) => x.id === num(p!.id));
      if (!proj) err(404, "Project not found");
      proj.team_name = String(b.team_name || "");
      out = proj;
    });
    return out;
  }
  if (m === "GET" && (p = match("/projects/:id/milestones", path))) {
    const proj = projectOr404(state, num(p.id));
    // Same access rule as the backend (and as the PUT handler below):
    // students only their own group's projects, teachers only assigned ones.
    if (me.role === "student") {
      const sp = studentOf(state, me.id);
      if (!sp || !proj.members.some((mm) => mm.student_id === sp.id)) {
        const g = state.groups.find((x) => x.id === proj.group_id);
        if (!g || !g.members.some((mm) => mm.student_id === sp?.id)) err(403, "You don't have access to this project's milestones");
      }
    } else if (me.role === "teacher") {
      const tp = state.teachers.find((x) => x.user.id === me.id);
      if (!tp || proj.teacher_id !== tp.id) err(403, "You don't have access to this project's milestones");
    }
    return state.milestones[num(p.id)] || [];
  }
  if (m === "PUT" && (p = match("/projects/:id/milestones/:mid", path))) {
    const b = (body || {}) as Record<string, unknown>;
    let out: unknown = null;
    updateDemo((draft) => {
      const proj = draft.projects.find((x) => x.id === num(p!.id));
      if (!proj) err(404, "Project not found");
      // Mirrors the backend's project access rule: students only their own
      // group's projects, mentors only their assigned projects.
      if (me.role === "teacher") {
        const tp = teacherOf(draft, me.id);
        if (!tp || tp.id !== proj.teacher_id) err(403, "You cannot update milestones for this project");
      } else if (me.role === "student") {
        const sp = studentOf(draft, me.id);
        const inGroup = proj.group_id
          ? draft.groups.some((g) => g.id === proj.group_id && g.members.some((mm) => mm.student_id === sp?.id))
          : false;
        if (!sp || (!proj.members.some((mm) => mm.student_id === sp.id) && !inGroup)) {
          err(403, "You cannot update milestones for this project");
        }
      }
      const list = draft.milestones[num(p!.id)] || [];
      const ms = list.find((x) => x.id === num(p!.mid));
      if (!ms) err(404, "Milestone not found");
      if (me.role === "student" && CURRENT_WEEK < (ms.unlocks_at_week || 1)) err(400, `This milestone unlocks in week ${ms.unlocks_at_week}`);
      if (b.status !== undefined) ms.status = b.status as Milestone["status"];
      if (b.notes !== undefined) ms.notes = b.notes as string | null;
      ms.updated_at = new Date().toISOString();
      out = ms;
      // Milestone updates notify the rest of the team and the mentor.
      const recipients = new Set<number>();
      for (const mm of proj.members) {
        const s = draft.students.find((x) => x.id === mm.student_id);
        if (s && s.user.id !== me.id) recipients.add(s.user.id);
      }
      const teacher = draft.teachers.find((x) => x.id === proj.teacher_id);
      if (teacher && teacher.user.id !== me.id) recipients.add(teacher.user.id);
      notify(draft, [...recipients], `Milestone '${ms.phase}' is now ${ms.status}`,
        `On '${proj.title}'.` + (b.notes ? ` Note: ${b.notes}` : ""), "milestone", proj.id);
    });
    return out;
  }
  if (m === "POST" && (p = match("/projects/:id/milestones", path))) {
    const b = (body || {}) as Record<string, unknown>;
    const proj = projectOr404(state, num(p.id));
    // Same access rule as milestone updates; approved projects only.
    if (!canAccessProjectDemo(state, me, proj)) err(403, "You cannot add milestones for this project");
    if (proj.status !== "approved") err(400, "Milestones can only be managed once a proposal is approved");
    const phase = String(b.phase || "").trim();
    if (!phase) err(400, "Milestone phase cannot be empty");
    let out: unknown = null;
    updateDemo((draft) => {
      const list = draft.milestones[num(p!.id)] || [];
      const orderIndex = list.length ? Math.max(...list.map((x) => x.order_index)) + 1 : 0;
      const ms = {
        id: nextDemoId(draft), project_id: proj.id, phase,
        order_index: orderIndex,
        status: "not_started" as const, notes: (b.notes as string) || null,
        updated_at: new Date().toISOString(),
        // Backend formula: int(order_index * 14 / phase_count) + 1, with
        // the new count (so a 7th milestone unlocks in week 13).
        unlocks_at_week: Math.floor((orderIndex * 14) / (list.length + 1)) + 1,
        current_week: CURRENT_WEEK,
      };
      draft.milestones[num(p!.id)] = [...list, ms];
      out = ms;
      const recipients = new Set<number>();
      for (const mm of proj.members) {
        const s = draft.students.find((x) => x.id === mm.student_id);
        if (s && s.user.id !== me.id) recipients.add(s.user.id);
      }
      const teacher = draft.teachers.find((x) => x.id === proj.teacher_id);
      if (teacher && teacher.user.id !== me.id) recipients.add(teacher.user.id);
      notify(draft, [...recipients], `New milestone '${phase}' added`, `On '${proj.title}'.`, "milestone", proj.id);
    });
    return out;
  }
  if (m === "GET" && (p = match("/projects/:id/progress", path))) {
    projectOr404(state, num(p.id));
    return progressOf(state, num(p.id));
  }
  if (m === "GET" && (p = match("/projects/:id/ai-review", path))) {
    const proj = projectOr404(state, num(p.id));
    return aiReviewFor(state, proj);
  }
  if (m === "GET" && (p = match("/projects/:id/similar", path))) {
    const proj = projectOr404(state, num(p.id));
    // Mirrors the fixed backend: access-checked, ranked, filtered to
    // matches above 0%, capped at `limit` (default 5), with year,
    // semester and description on each match. historical_only restricts
    // to the archive, which is what the mentor detail requests.
    if (!canAccessProjectDemo(state, me, proj)) err(403, "You cannot view similar projects for this project");
    const limit = Number(q.get("limit") || "5");
    const historicalOnly = q.get("historical_only") === "true";
    const mine = new Set(tokenize(`${proj.title} ${proj.description}`));
    const myFiles = new Set((state.uploads[proj.id] || []).flatMap((u) => (u.file_manifest || []).map((f) => f.name)));
    return state.projects
      .filter((x) => x.id !== proj.id && x.status === "approved" && (!historicalOnly || x.is_historical))
      .map((x) => {
        const theirs = new Set(tokenize(`${x.title} ${x.description}`));
        const overlap = [...mine].filter((w) => theirs.has(w)).length;
        const description_similarity = Math.round((100 * overlap) / Math.max(1, mine.size) * 10) / 10;
        const theirFiles = new Set((state.uploads[x.id] || []).flatMap((u) => (u.file_manifest || []).map((f) => f.name)));
        const code_similarity = myFiles.size && theirFiles.size
          ? Math.round((100 * [...myFiles].filter((f) => theirFiles.has(f)).length) / Math.max(1, myFiles.size) * 10) / 10
          : null;
        return {
          project_id: x.id, title: x.title, domain: x.domain, is_historical: x.is_historical,
          academic_year: x.academic_year, semester: (x as Project & { semester?: string }).semester || null,
          description: x.description,
          description_similarity, code_similarity, source: "similarity",
        };
      })
      .filter((x) => x.description_similarity > 0)
      .sort((a, b) => b.description_similarity - a.description_similarity)
      .slice(0, Math.max(limit, 0));
  }
  if (m === "GET" && (p = match("/projects/:id/flowchart", path))) {
    const proj = projectOr404(state, num(p.id));
    const list = state.uploads[proj.id] || [];
    if (!list.length) err(404, "No uploads yet for this project");
    const manifest = list[list.length - 1].file_manifest || [];
    const nodes = ["Start", ...manifest.map((f) => f.name.replace(/[^a-zA-Z0-9]/g, " ")), "End"];
    const mermaid = [
      "flowchart TD",
      ...nodes.map((n, i) => (i === 0 ? `    A["${n}"]` : `    ${String.fromCharCode(64 + i)}["${n}"]`)),
      ...nodes.slice(1).map((_, i) => `    ${String.fromCharCode(64 + i)} --> ${String.fromCharCode(65 + i)}`),
    ].join("\n");
    return {
      mermaid,
      note: "Demo flowchart derived from the latest upload manifest (not generated from source analysis).",
      source: "heuristic",
    };
  }
  if (m === "GET" && (p = match("/projects/:id/viva", path))) {
    const proj = projectOr404(state, num(p.id));
    return {
      project_title: proj.title,
      questions: [
        `What problem does "${proj.title}" solve, and for whom?`,
        `Why did you choose the ${proj.domain} approach for this project?`,
        "Which part of the implementation was the hardest, and how did you solve it?",
        "How would you scale this project if the user base grew tenfold?",
        "What would you do differently if you started this project again?",
      ],
      source: "template",
    };
  }
  if (m === "GET" && (p = match("/projects/:id/evaluations", path))) {
    projectOr404(state, num(p.id));
    const progress = progressOf(state, num(p.id));
    return (state.evaluations[num(p.id)] || []).map((e) => ({
      ...e,
      ai_suggested_score: e.ai_suggested_score ?? (
        ["Documentation", "Testing", "Code Quality", "Functionality"].includes(e.criterion)
          ? Math.round(e.max_marks * (progress.progress_percent / 100) * 10) / 10
          : null
      ),
    }));
  }
  if (m === "PUT" && (p = match("/projects/:id/evaluations/:eid", path))) {
    requireRole(me, "teacher", "admin");
    const b = (body || {}) as Record<string, unknown>;
    // Ownership gap fixed (mirrors the backend): only the assigned mentor
    // (admin exempt) may score a project's rubric.
    const projForEval = projectOr404(state, num(p.id));
    if (me.role === "teacher") {
      const tp = teacherOf(state, me.id);
      if (!tp || tp.id !== projForEval.teacher_id) err(403, "Only the assigned mentor can score this project");
    }
    let out: unknown = null;
    updateDemo((draft) => {
      const list = draft.evaluations[num(p!.id)] || [];
      const ev = list.find((x) => x.id === num(p!.eid));
      if (!ev) err(404, "Evaluation criterion not found");
      if (b.teacher_score !== undefined) {
        if (b.teacher_score !== null && (Number(b.teacher_score) < 0 || Number(b.teacher_score) > ev.max_marks)) err(400, `Score must be between 0 and ${ev.max_marks}`);
        ev.teacher_score = b.teacher_score as number | null;
      }
      if (b.comments !== undefined) ev.comments = b.comments as string | null;
      out = ev;
    });
    return out;
  }
  if (m === "GET" && (p = match("/projects/:id/evaluations/summary", path))) {
    projectOr404(state, num(p.id));
    const list = state.evaluations[num(p.id)] || [];
    const scored = list.filter((e) => e.teacher_score !== null && e.teacher_score !== undefined);
    const totalMax = list.reduce((s, e) => s + e.max_marks, 0);
    const totalScore = scored.reduce((s, e) => s + (e.teacher_score || 0), 0);
    return {
      total_max: totalMax, total_scored: totalScore,
      percent: totalMax ? Math.round((100 * totalScore) / totalMax * 10) / 10 : 0,
      scored_criteria: scored.length, total_criteria: list.length,
    };
  }
  if (m === "GET" && (p = match("/projects/:id/uploads", path))) {
    const proj = projectOr404(state, num(p.id));
    // Same access rule as the backend's list_uploads: students only their
    // own group's projects, teachers only assigned ones.
    if (me.role === "student") {
      const sp = studentOf(state, me.id);
      if (!sp || !proj.members.some((mm) => mm.student_id === sp.id)) {
        const g = state.groups.find((x) => x.id === proj.group_id);
        if (!g || !g.members.some((mm) => mm.student_id === sp?.id)) err(403, "You don't have access to this project's files");
      }
    } else if (me.role === "teacher") {
      const tp = state.teachers.find((x) => x.user.id === me.id);
      if (!tp || proj.teacher_id !== tp.id) err(403, "You don't have access to this project's files");
    }
    return [...(state.uploads[num(p.id)] || [])].sort((a, b) => b.version_number - a.version_number);
  }
  if (m === "POST" && (p = match("/projects/:id/uploads", path))) {
    requireRole(me, "student");
    const proj = projectOr404(state, num(p.id));
    const sp = studentOf(state, me.id);
    if (!sp) err(404, "Student profile not found");
    if (!proj.members.some((mm) => mm.student_id === sp.id)) err(403, "You are not part of this project team");
    const file = form?.get("file") as File | null;
    if (!file) err(400, "No file uploaded");
    if (!file.name.toLowerCase().endsWith(".zip")) err(400, "Only ZIP files are accepted");
    let out: unknown = null;
    updateDemo((draft) => {
      const prev = draft.uploads[proj.id] || [];
      const prevManifest = prev.length ? (prev[prev.length - 1].file_manifest || []) : [];
      const prevNames = new Set(prevManifest.map((f) => f.name));
      const version = prev.length ? prev[prev.length - 1].version_number + 1 : 1;
      const entry = {
        id: nextDemoId(draft), project_id: proj.id, version_number: version,
        uploaded_by_id: sp.id, uploaded_by_name: sp.user.full_name,
        original_filename: file.name, file_count: 1, total_size_bytes: file.size,
        file_manifest: [{ name: file.name, size: file.size, hash: `demo-${version}` }],
        notes: (form?.get("notes") as string) || null,
        files_added: prevNames.has(file.name) ? [] : [file.name],
        files_modified: prevNames.has(file.name) ? [file.name] : [],
        files_removed: [],
        ai_progress_summary: `Version ${version} uploaded and recorded.`,
        ai_progress_source: "heuristic", ai_activity_level: "medium",
        uploaded_at: new Date().toISOString(),
      };
      draft.uploads[proj.id] = [...prev, entry];
      out = entry;
      // Mentors are notified of document uploads on their assigned projects.
      const teacher = draft.teachers.find((x) => x.id === proj.teacher_id);
      if (teacher) {
        notify(draft, [teacher.user.id], `New document uploaded for '${proj.title}'`,
          `Version ${version} (${file.name}) was uploaded by the team.`, "upload", proj.id);
      }
    });
    return out;
  }

  // ---- Groups ----
  if (m === "GET" && path === "/groups") {
    let list = state.groups;
    if (me.role === "teacher") {
      const tp = teacherOf(state, me.id);
      list = list.filter((g) => g.mentor_id === tp?.id);
    }
    if (q.get("status")) list = list.filter((g) => g.status === q.get("status"));
    if (q.get("batch")) list = list.filter((g) => g.batch === q.get("batch"));
    // Year of study (derived from members) — NOT the academic session.
    if (q.get("year_of_study")) list = list.filter((g) => groupYearOf(state, g) === q.get("year_of_study"));
    return list;
  }
  if (m === "POST" && path === "/groups") {
    requireRole(me, "coordinator", "admin");
    const b = (body || {}) as Record<string, unknown>;
    const memberIds = (b.member_student_ids as number[]) || [];
    validateGroupSize(memberIds.length);
    validateSameBatch(state, memberIds);
    if (!b.batch) err(400, "Batch is required");
    for (const sid of memberIds) {
      const s = state.students.find((x) => x.id === sid);
      if (!s) err(404, "Student not found");
      if (s.batch !== b.batch) err(400, "Group members must belong to the same batch");
      if (inOtherLiveGroup(state, sid)) err(400, `${s.user.full_name} is already in a live group`);
    }
    let out: unknown = null;
    updateDemo((draft) => {
      const id = nextDemoId(draft);
      const group: Group = {
        id, name: String(b.name || `Group ${id}`), academic_year: "2026-2027",
        division: String(b.division || ""), batch: String(b.batch),
        mentor_id: b.mentor_id !== undefined && b.mentor_id !== null ? num(String(b.mentor_id)) : null,
        status: memberIds.length < MAX_TEAM_SIZE ? "needs_review" : "draft",
        exception_approved: false, exception_reason: null,
        created_at: new Date().toISOString(),
        members: memberIds.map((sid, i) => ({
          student_id: sid, is_leader: i === 0,
          student_name: draft.students.find((s) => s.id === sid)?.user.full_name || "Unknown",
        })),
      };
      draft.groups.push(group);
      out = group;
    });
    return out;
  }
  if (m === "POST" && path === "/groups/generate") {
    requireRole(me, "coordinator", "admin");
    const b = (body || {}) as Record<string, unknown>;
    if (!b.batch) err(400, "Batch is required");
    const name = String(b.name || `Batch ${b.batch}`);
    const candidates = state.students.filter((s) =>
      s.batch === b.batch && (!b.division || s.division === b.division) && !inOtherLiveGroup(state, s.id),
    );
    const mentorId = b.mentor_id !== undefined && b.mentor_id !== null ? num(String(b.mentor_id)) : null;
    const created: Group[] = [];
    updateDemo((draft) => {
      for (let i = 0; i < candidates.length; i += MAX_TEAM_SIZE) {
        const chunk = candidates.slice(i, i + MAX_TEAM_SIZE);
        const id = nextDemoId(draft);
        const group: Group = {
          id, name: `${name} — Group ${Math.floor(i / MAX_TEAM_SIZE) + 1}`,
          academic_year: "2026-2027", division: String(b.division || chunk[0].division),
          batch: String(b.batch), mentor_id: mentorId,
          status: chunk.length < MAX_TEAM_SIZE ? "needs_review" : "draft",
          exception_approved: false, exception_reason: null,
          created_at: new Date().toISOString(),
          members: chunk.map((s, j) => ({ student_id: s.id, is_leader: j === 0, student_name: s.user.full_name })),
        };
        draft.groups.push(group);
        created.push(group);
      }
    });
    // The page expects the created groups as a plain array.
    return created;
  }
  if (m === "GET" && path === "/groups/mine") {
    requireRole(me, "student");
    const sp = studentOf(state, me.id);
    return state.groups.filter((g) => g.members.some((x) => x.student_id === sp?.id));
  }
  if (m === "GET" && (p = match("/groups/:id", path))) {
    return groupOr404(state, num(p.id));
  }
  if (m === "POST" && (p = match("/groups/:id/members", path))) {
    requireRole(me, "coordinator", "admin");
    const b = (body || {}) as Record<string, unknown>;
    let out: unknown = null;
    updateDemo((draft) => {
      const g = draft.groups.find((x) => x.id === num(p!.id));
      if (!g) err(404, "Group not found");
      if (g.status === "archived") err(400, "Cannot modify an archived group");
      const sid = num(String(b.student_id));
      const s = draft.students.find((x) => x.id === sid);
      if (!s) err(404, "Student not found");
      if (g.members.length >= MAX_TEAM_SIZE) err(400, "Group is already at 4 members");
      if (g.members.some((x) => x.student_id === sid)) err(400, "Student is already in this group");
      if (s.batch !== g.batch) err(400, "Group members must belong to the same batch");
      if (inOtherLiveGroup(draft, sid, g.id)) err(400, `${s.user.full_name} is already in a live group`);
      g.members.push({ student_id: sid, is_leader: g.members.length === 0, student_name: s.user.full_name });
      out = g;
    });
    return out;
  }
  if (m === "DELETE" && (p = match("/groups/:id/members/:sid", path))) {
    requireRole(me, "coordinator", "admin");
    let out: unknown = null;
    updateDemo((draft) => {
      const g = draft.groups.find((x) => x.id === num(p!.id));
      if (!g) err(404, "Group not found");
      if (!g.members.some((x) => x.student_id === num(p!.sid))) err(404, "Member not found in this group");
      g.members = g.members.filter((x) => x.student_id !== num(p!.sid));
      out = g;
    });
    return out;
  }
  if (m === "PUT" && (p = match("/groups/:id/mentor", path))) {
    requireRole(me, "coordinator", "admin");
    const b = (body || {}) as Record<string, unknown>;
    let out: unknown = null;
    updateDemo((draft) => {
      const g = draft.groups.find((x) => x.id === num(p!.id));
      if (!g) err(404, "Group not found");
      const t = draft.teachers.find((x) => x.id === num(String(b.mentor_id)));
      if (!t || t.id === 7) err(404, "Mentor not found");
      g.mentor_id = t.id;
      out = g;
    });
    return out;
  }
  if (m === "PUT" && (p = match("/groups/:id/leader", path))) {
    // Coordinator assigns (or reassigns) the group leader — the proposal
    // workflow depends on it (only the leader submits).
    requireRole(me, "coordinator", "admin");
    const b = (body || {}) as Record<string, unknown>;
    let out: unknown = null;
    updateDemo((draft) => {
      const g = draft.groups.find((x) => x.id === num(p!.id));
      if (!g) err(404, "Group not found");
      const sid = num(String(b.student_id));
      if (!g.members.some((x) => x.student_id === sid)) err(404, "Student is not a member of this group");
      g.members.forEach((x) => { x.is_leader = x.student_id === sid; });
      out = g;
    });
    return out;
  }
  if (m === "PUT" && (p = match("/groups/:id/exception", path))) {
    requireRole(me, "coordinator", "admin");
    const b = (body || {}) as Record<string, unknown>;
    let out: unknown = null;
    updateDemo((draft) => {
      const g = draft.groups.find((x) => x.id === num(p!.id));
      if (!g) err(404, "Group not found");
      g.exception_approved = b.approve !== false;
      g.exception_reason = (b.reason as string) || null;
      out = g;
    });
    return out;
  }
  if (m === "POST" && (p = match("/groups/:id/publish", path))) {
    requireRole(me, "coordinator", "admin");
    let out: unknown = null;
    updateDemo((draft) => {
      const g = draft.groups.find((x) => x.id === num(p!.id));
      if (!g) err(404, "Group not found");
      if (g.members.length === 0) err(400, "Cannot publish an empty group");
      if (g.members.length < MAX_TEAM_SIZE && !g.exception_approved) err(400, "Incomplete group needs coordinator exception approval before publishing");
      g.status = "active";
      out = g;
      const userIds = g.members.map((x) => draft.students.find((s) => s.id === x.student_id)?.user.id || 0);
      notify(draft, userIds, `Group '${g.name}' is now active`, "Your group has been published by the coordinator.", "group");
    });
    return out;
  }
  if (m === "DELETE" && (p = match("/groups/:id", path))) {
    requireRole(me, "admin");
    let out: unknown = null;
    updateDemo((draft) => {
      const g = draft.groups.find((x) => x.id === num(p!.id));
      if (!g) err(404, "Group not found");
      g.status = "archived";
      out = g;
    });
    return out;
  }

  // ---- Roster ----
  if (m === "GET" && path === "/roster") {
    requireRole(me, "admin", "coordinator");
    let list = state.roster;
    if (q.get("role")) list = list.filter((r) => r.role === q.get("role"));
    if (q.get("batch")) list = list.filter((r) => r.batch === q.get("batch"));
    if (q.get("year")) list = list.filter((r) => r.year === q.get("year"));
    const search = (q.get("search") || "").toLowerCase();
    if (search) list = list.filter((r) => `${r.full_name || ""} ${r.email}`.toLowerCase().includes(search));
    return list;
  }
  if (m === "POST" && path === "/roster/import") {
    requireRole(me, "admin", "coordinator");
    const file = form?.get("file") as File | null;
    if (!file) err(400, "No file uploaded");
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const header = (lines[0] || "").toLowerCase().split(",").map((h) => h.trim());
    const idx = (name: string) => header.indexOf(name);
    let created = 0, updated = 0;
    const errors: { row: number; detail: string }[] = [];
    updateDemo((draft) => {
      lines.slice(1).forEach((line, i) => {
        const cols = line.split(",").map((c) => c.trim());
        const email = cols[idx("email")] || "";
        if (!email.includes("@")) { errors.push({ row: i + 2, detail: "Missing or invalid email" }); return; }
        const existing = draft.roster.find((r) => r.email.toLowerCase() === email.toLowerCase());
        const entry = {
          email, full_name: cols[idx("full_name")] || null,
          role: cols[idx("role")] || "student",
          year: cols[idx("year")] || null, branch: cols[idx("branch")] || null,
          division: cols[idx("division")] || null, batch: cols[idx("batch")] || null,
          imported_from: file.name, created_at: new Date().toISOString(),
        };
        if (existing) { Object.assign(existing, entry); updated++; }
        else { draft.roster.push({ id: nextDemoId(draft), ...entry }); created++; }
      });
    });
    return { created, updated, errors: errors.slice(0, 50) };
  }
  if (m === "DELETE" && (p = match("/roster/:id", path))) {
    requireRole(me, "admin");
    updateDemo((draft) => {
      draft.roster = draft.roster.filter((r) => r.id !== num(p!.id));
    });
    return { ok: true };
  }

  // ---- Notifications ----
  if (m === "GET" && path === "/notifications/mine") {
    const limit = Number(q.get("limit") || "50");
    let list = state.notifications.filter((n) => n.user_id === me.id);
    if (q.get("unread_only") === "true") list = list.filter((n) => !n.is_read);
    if (q.get("kind")) list = list.filter((n) => n.kind === q.get("kind"));
    return list
      .slice(0, limit)
      .map(({ user_id, ...rest }) => rest);
  }
  if (m === "PUT" && path === "/notifications/read-all") {
    let updated = 0;
    updateDemo((draft) => {
      for (const n of draft.notifications) {
        if (n.user_id === me.id && !n.is_read) {
          n.is_read = true;
          updated += 1;
        }
      }
    });
    return { updated };
  }
  if (m === "PUT" && (p = match("/notifications/:id/read", path))) {
    let out: unknown = null;
    updateDemo((draft) => {
      const n = draft.notifications.find((x) => x.id === num(p!.id));
      if (!n) err(404, "Notification not found");
      if (n.user_id !== me.id) err(403, "This notification is not yours");
      n.is_read = true;
      out = n;
    });
    return out;
  }

  // ---- Announcements ----
  if (m === "GET" && path === "/announcements") {
    const active = state.announcements.filter((a) => a.is_active);
    if (["admin", "coordinator", "teacher"].includes(me.role)) return active;
    const sp = studentOf(state, me.id);
    const myGroups = sp ? state.groups.filter((g) => g.members.some((x) => x.student_id === sp.id)) : [];
    return active.filter((a) =>
      a.audience === "all" ||
      (a.audience === "year" && a.audience_value === sp?.year) ||
      (a.audience === "batch" && a.audience_value === sp?.batch) ||
      (a.audience === "group" && myGroups.some((g) => String(g.id) === a.audience_value)),
    );
  }
  if (m === "POST" && path === "/announcements") {
    // Broadcasting is the coordinator's job, not the admin's.
    requireRole(me, "coordinator");
    const b = (body || {}) as Record<string, unknown>;
    const audience = String(b.audience || "all");
    if (!["all", "year", "batch", "group"].includes(audience)) err(400, "Invalid audience");
    if (audience !== "all" && !b.audience_value) err(400, "Audience value is required for this audience");
    let out: unknown = null;
    updateDemo((draft) => {
      const id = nextDemoId(draft);
      const a = {
        id, title: String(b.title), body: String(b.body), audience,
        audience_value: b.audience_value ? String(b.audience_value) : null,
        created_by_id: me.id, is_active: true, created_at: new Date().toISOString(),
      };
      draft.announcements.unshift(a);
      out = a;
    });
    return out;
  }
  if (m === "PUT" && (p = match("/announcements/:id", path))) {
    requireRole(me, "coordinator");
    const b = (body || {}) as Record<string, unknown>;
    let out: unknown = null;
    updateDemo((draft) => {
      const a = draft.announcements.find((x) => x.id === num(p!.id));
      if (!a) err(404, "Announcement not found");
      // No own-only check: there is exactly one coordinator, and a replaced
      // coordinator's successor must still manage past notices.
      if (b.title !== undefined) a.title = b.title as string;
      if (b.body !== undefined) a.body = b.body as string;
      out = a;
    });
    return out;
  }
  if (m === "DELETE" && (p = match("/announcements/:id", path))) {
    requireRole(me, "coordinator");
    updateDemo((draft) => {
      const a = draft.announcements.find((x) => x.id === num(p!.id));
      if (!a) err(404, "Announcement not found");
      a.is_active = false;
    });
    return { ok: true };
  }

  // ---- Admin ----
  if (m === "GET" && path === "/admin/users") {
    requireRole(me, "admin");
    let list = state.users.filter((u) => u.email !== "project.archive@demo.com");
    if (q.get("role")) list = list.filter((u) => u.role === q.get("role"));
    const search = (q.get("search") || "").toLowerCase();
    if (search) list = list.filter((u) => `${u.full_name} ${u.email}`.toLowerCase().includes(search));
    return list.map(({ password, ...rest }) => rest);
  }
  if (m === "POST" && path === "/admin/users") {
    requireRole(me, "admin");
    const b = (body || {}) as Record<string, unknown>;
    if (!String(b.email || "").includes("@")) err(400, "Enter a valid email address");
    if (String(b.password || "").length < 8) err(400, "Password must be at least 8 characters");
    // Exactly one coordinator: creating a second one is refused; the
    // Replace coordinator endpoint appoints a different person instead.
    if (b.role === "coordinator" && state.users.some((u) => u.role === "coordinator" && u.is_active)) {
      err(400, "There is already an active coordinator. Use Replace coordinator to appoint a different person.");
    }
    if (state.users.some((u) => u.email.toLowerCase() === String(b.email).toLowerCase())) err(400, "An account with this email already exists");
    let out: unknown = null;
    updateDemo((draft) => {
      const user: DemoUser = {
        id: nextDemoId(draft), email: String(b.email), full_name: String(b.full_name || "Demo User"),
        role: String(b.role || "student") as never, email_verified: true, is_active: true,
        password: String(b.password),
      };
      draft.users.push(user);
      if (user.role === "student") {
        draft.students.push({
          id: nextDemoId(draft), roll_number: String(b.roll_number || ""),
          branch: String(b.branch || ""), year: String(b.year || ""),
          division: String(b.division || ""), batch: String(b.batch || ""),
          skills: [], interests: [], github_url: null, user,
        });
      } else if (user.role === "teacher") {
        draft.teachers.push({ id: nextDemoId(draft), department: "Computer Engineering", user });
      }
      const { password, ...rest } = user;
      out = rest;
    });
    return out;
  }
  if (m === "PUT" && path === "/admin/coordinator") {
    requireRole(me, "admin");
    const b = (body || {}) as Record<string, unknown>;
    let out: unknown = null;
    updateDemo((draft) => {
      let target: DemoUser | undefined;
      if (b.user_id !== undefined && b.user_id !== null) {
        target = draft.users.find((u) => u.id === num(b.user_id as never));
        if (!target) err(404, "User not found");
        if (target!.role === "admin") err(400, "An admin account cannot also be the coordinator");
        if (!target!.is_active) err(400, "A deactivated account cannot become coordinator");
      } else {
        if (!String(b.email || "").includes("@") || !b.full_name || String(b.password || "").length < 8) {
          err(400, "Provide user_id of an existing user, or email + full_name + password (8+ characters) for a new coordinator");
        }
        if (draft.users.some((u) => u.email.toLowerCase() === String(b.email).toLowerCase())) {
          err(400, "An account with this email already exists");
        }
        target = {
          id: nextDemoId(draft), email: String(b.email), full_name: String(b.full_name),
          role: "coordinator", email_verified: true, is_active: true, password: String(b.password),
        };
        draft.users.push(target);
      }
      // Demote the previous coordinator(s) to teacher so their account
      // keeps working; only one active coordinator can exist afterwards.
      draft.users.forEach((u) => {
        if (u.role === "coordinator" && u.id !== target!.id) {
          u.role = "teacher";
          if (!draft.teachers.some((t) => t.user.id === u.id)) {
            draft.teachers.push({ id: nextDemoId(draft), department: "Computer Engineering", user: u });
          }
        }
      });
      target!.role = "coordinator";
      const { password: _pw, ...rest } = target!;
      out = rest;
    });
    return out;
  }
  if (m === "PUT" && (p = match("/admin/users/:id/active", path))) {
    requireRole(me, "admin");
    if (num(p.id) === me.id) err(400, "You cannot deactivate your own account");
    const active = q.get("active") === "true";
    let out: unknown = null;
    updateDemo((draft) => {
      const u = draft.users.find((x) => x.id === num(p!.id));
      if (!u) err(404, "User not found");
      u.is_active = active;
      out = u;
    });
    return out;
  }
  if (m === "GET" && path === "/admin/analytics") {
    requireRole(me, "admin");
    const byStatus: Record<string, number> = {};
    const byDomain: Record<string, number> = {};
    state.projects.forEach((x) => {
      byStatus[x.status] = (byStatus[x.status] || 0) + 1;
      byDomain[x.domain] = (byDomain[x.domain] || 0) + 1;
    });
    const scored = Object.values(state.evaluations).flat().filter((e) => e.teacher_score !== null && e.teacher_score !== undefined);
    const avg = scored.length
      ? Math.round((100 * scored.reduce((s, e) => s + (e.teacher_score || 0), 0)) / scored.reduce((s, e) => s + e.max_marks, 0) * 10) / 10
      : null;
    return {
      users: {
        total: state.users.length,
        students: state.users.filter((u) => u.role === "student").length,
        teachers: state.users.filter((u) => u.role === "teacher").length,
      },
      projects: {
        total: state.projects.length, by_status: byStatus, by_domain: byDomain,
        historical: state.projects.filter((x) => x.is_historical).length,
      },
      groups: {
        total: state.groups.length,
        active: state.groups.filter((g) => g.status === "active").length,
      },
      uploads: { total: Object.values(state.uploads).flat().length },
      evaluations: { scored_criteria: scored.length, average_score_percent: avg },
    };
  }
  if (m === "GET" && path === "/admin/settings") {
    requireRole(me, "admin");
    return {
      institutional_email_domain: "@demo.com",
      admin_emails_count: state.users.filter((u) => u.role === "admin").length,
      coordinator_emails_count: state.users.filter((u) => u.role === "coordinator").length,
      max_team_size: MAX_TEAM_SIZE,
      frontend_origins: ["http://localhost:5173"],
      storage: { bucket: "project-uploads (demo)", configured: true },
      ai: { provider: "demo (heuristic)", llm_configured: false, embeddings_configured: false, embedding_dim: 1536 },
      email: { smtp_configured: false },
    };
  }

  // ---- Coordinator ----
  if (m === "GET" && path === "/coordinator/reports") {
    requireRole(me, "coordinator", "admin");
    return state.groups.map((g) => {
      const projects = state.projects.filter((x) => x.team_name === g.name && !x.is_historical);
      const ms = projects.flatMap((x) => state.milestones[x.id] || []);
      const done = ms.filter((x) => x.status === "completed").length;
      return {
        group_id: g.id, group_name: g.name, batch: g.batch, division: g.division,
        status: g.status, member_count: g.members.length,
        mentor_name: state.teachers.find((t) => t.id === g.mentor_id)?.user.full_name || null,
        projects: projects.map((x) => ({ id: x.id, title: x.title, status: x.status })),
        milestone_progress_percent: ms.length ? Math.round((100 * done) / ms.length * 10) / 10 : 0,
        milestones_completed: done, milestones_total: ms.length,
      };
    });
  }
  if (m === "GET" && path === "/coordinator/workload") {
    requireRole(me, "coordinator", "admin");
    return state.teachers.filter((t) => t.id !== 7).map((t) => {
      const approved = state.projects.filter((x) => x.teacher_id === t.id && x.status === "approved");
      const ms = approved.flatMap((x) => state.milestones[x.id] || []);
      const done = ms.filter((x) => x.status === "completed").length;
      return {
        teacher_id: t.id, name: t.user.full_name, department: t.department,
        group_count: state.groups.filter((g) => g.mentor_id === t.id).length,
        student_count: state.groups.filter((g) => g.mentor_id === t.id).reduce((s, g) => s + g.members.length, 0),
        pending_reviews: state.projects.filter((x) => x.teacher_id === t.id && x.status === "pending").length,
        approved_projects: approved.length,
        milestone_progress_percent: ms.length ? Math.round((100 * done) / ms.length * 10) / 10 : 0,
      };
    });
  }

  // ---- Academic overview ----
  if (m === "GET" && path === "/academic/overview") {
    requireRole(me, "admin", "coordinator");
    // Pages expect one row per batch/division with a roster count.
    const rows = new Map<string, { year: null; branch: null; division: string; batch: string; roster_count: number }>();
    state.roster.forEach((r) => {
      if (!r.batch) return;
      const key = `${r.batch}/${r.division || ""}`;
      const cur = rows.get(key) || { year: null, branch: null, division: r.division || "", batch: r.batch, roster_count: 0 };
      cur.roster_count++;
      rows.set(key, cur);
    });
    // The Structure page also needs group counts per batch+status; the
    // missing field used to crash that page to a blank dark screen.
    const groups_by_batch: Record<string, Record<string, number>> = {};
    state.groups.forEach((g) => {
      if (!g.batch) return;
      groups_by_batch[g.batch] = groups_by_batch[g.batch] || {};
      groups_by_batch[g.batch][g.status] = (groups_by_batch[g.batch][g.status] || 0) + 1;
    });
    return { batches: [...rows.values()], groups_by_batch, total_roster: state.roster.length, total_groups: state.groups.length };
  }

  // ---- Recommendations (computed live from the demo student's skills) ----
  if (m === "GET" && path === "/recommendations") {
    requireRole(me, "student");
    const sp = studentOf(state, me.id);
    if (!sp) err(404, "Student profile not found");
    if (!sp.skills.length && !sp.interests.length) err(400, "Add skills or interests to your profile first");
    const profileWords = new Set([...sp.skills.flatMap((s) => tokenize(s)), ...sp.interests.flatMap((s) => tokenize(s))]);
    const mine = state.projects.filter((x) => x.members.some((mm) => mm.student_id === sp.id)).map((x) => x.id);
    // Backend shape: { project_id, title, domain, match_score, reason,
    // source }. (The old demo shape returned full projects with a
    // similarity_score field, which the Recommendations page ignores —
    // it used to render "undefined%".)
    const scored = state.projects
      .filter((x) => x.status === "approved" && !mine.includes(x.id))
      .map((x) => {
        const words = new Set(tokenize(`${x.title} ${x.description} ${x.domain}`));
        const overlap = [...profileWords].filter((w) => words.has(w));
        return { project: x, score: Math.min(100, overlap.length * 25), overlap };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
      .map((x) => ({
        project_id: x.project.id, title: x.project.title, domain: x.project.domain,
        match_score: x.score, source: "similarity",
        reason: `Matches your profile on: ${x.overlap.join(", ") || "related keywords"}`,
      }));
    return scored;
  }

  // ---- Project Recommendation Engine (suggestions, NOT similarity) ----
  // The /recommendations route above returns historical projects; these
  // routes return only curated catalogue ideas, scored by the identical
  // rule-based formulas in ./recommendations.ts (ported from the backend).
  if (m === "GET" && path === "/recommendations/ideas") {
    requireRole(me, "student");
    const sp = studentOf(state, me.id);
    if (!sp) err(404, "Student profile not found");
    const limit = Math.max(5, Math.min(10, Number(q.get("limit") || 8) || 8));
    return state.recommendationIdeas
      .filter((i) => i.is_active)
      .map((i) => ({ ...i, ...scoreIdea(profileFromStudent(sp), i), source: "suggestion" as const }))
      .sort((a, b) => b.overall - a.overall)
      .slice(0, limit);
  }
  const ideaDetail = path.match(/^\/recommendations\/ideas\/(\d+)$/);
  if (m === "GET" && ideaDetail) {
    requireRole(me, "student");
    const sp = studentOf(state, me.id);
    if (!sp) err(404, "Student profile not found");
    const idea = state.recommendationIdeas.find((i) => i.id === Number(ideaDetail[1]) && i.is_active);
    if (!idea) err(404, "Project idea not found");
    return { ...idea, ...scoreIdea(profileFromStudent(sp), idea), source: "suggestion" as const };
  }
  if (m === "GET" && path === "/recommendation-ideas") {
    requireRole(me, "admin", "coordinator");
    const list = q.get("include_inactive") === "true"
      ? state.recommendationIdeas
      : state.recommendationIdeas.filter((i) => i.is_active);
    return [...list].sort((a, b) => a.id - b.id);
  }
  if (m === "POST" && path === "/recommendation-ideas") {
    requireRole(me, "admin", "coordinator");
    const b = (body || {}) as Record<string, unknown>;
    validateIdeaPayload(b, false);
    let created: unknown = null;
    updateDemo((draft) => {
      const id = nextDemoId(draft);
      const idea = {
        id, title: b.title as string, description: b.description as string,
        domain: b.domain as string, required_skills: (b.required_skills as string[]) || [],
        suggested_years: (b.suggested_years as string[]) || [],
        difficulty: (b.difficulty as string) || "Beginner",
        technologies: (b.technologies as string[]) || [],
        learning_objectives: (b.learning_objectives as string[]) || [],
        tags: (b.tags as string[]) || [], is_active: true, created_by_id: me.id,
      };
      draft.recommendationIdeas.push(idea);
      created = idea;
    });
    return created;
  }
  const ideaManage = path.match(/^\/recommendation-ideas\/(\d+)$/);
  if ((m === "PUT" || m === "DELETE") && ideaManage) {
    requireRole(me, "admin", "coordinator");
    const id = Number(ideaManage[1]);
    if (m === "DELETE") {
      let out: unknown = null;
      updateDemo((draft) => {
        const idea = draft.recommendationIdeas.find((i) => i.id === id);
        if (!idea) err(404, "Project idea not found");
        idea!.is_active = false;
        out = idea;
      });
      return out;
    }
    const b = (body || {}) as Record<string, unknown>;
    validateIdeaPayload(b, true);
    let out: unknown = null;
    updateDemo((draft) => {
      const idea = draft.recommendationIdeas.find((i) => i.id === id);
      if (!idea) err(404, "Project idea not found");
      for (const k of ["title", "description", "domain", "required_skills", "suggested_years", "difficulty", "technologies", "learning_objectives", "tags", "is_active"]) {
        if (b[k] !== undefined) (idea as unknown as Record<string, unknown>)[k] = b[k];
      }
      out = idea;
    });
    return out;
  }
  const adminStudent = path.match(/^\/admin\/students\/(\d+)$/);
  if (m === "PUT" && adminStudent) {
    requireRole(me, "admin");
    const b = (body || {}) as Record<string, unknown>;
    let out: unknown = null;
    updateDemo((draft) => {
      const p = draft.students.find((s) => s.id === Number(adminStudent[1]));
      if (!p) err(404, "Student profile not found");
      for (const k of ["year", "division", "batch", "skills", "interests", "preferred_domains", "experience_level", "preferred_technologies"]) {
        if (b[k] !== undefined) (p as unknown as Record<string, unknown>)[k] = b[k];
      }
      out = p;
    });
    return out;
  }

  // Sponsored projects are not part of the demo pages; return an empty list
  // rather than failing if any future page calls them.
  if (m === "GET" && path === "/sponsored") return [];

  err(404, `Demo route not implemented: ${m} ${path}`);
}
