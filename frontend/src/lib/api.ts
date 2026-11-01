import { DEMO_MODE } from "./demo/config";
import { demoRequest } from "./demo/router";

export const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined) || "http://localhost:8000";

const TOKEN_KEY = "ape_token";
const USER_KEY = "ape_user";

export interface AuthUser {
  user_id: number;
  full_name: string;
  role: "student" | "teacher" | "admin" | "coordinator";
  token: string;
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY) || sessionStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

/** remember=true persists across browser restarts (localStorage); false keeps the
 *  session only for this tab session (sessionStorage). */
export function saveSession(user: AuthUser, remember = true) {
  const store = remember ? localStorage : sessionStorage;
  store.setItem(TOKEN_KEY, user.token);
  store.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function parseError(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === "string") return data.detail;
    if (Array.isArray(data?.detail)) {
      return data.detail.map((d: { msg?: string }) => d.msg || "Invalid input").join("; ");
    }
  } catch {
    /* fall through */
  }
  return `Request failed (${res.status})`;
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; form?: FormData } = {},
): Promise<T> {
  // Demo Mode: answer locally, never touch the network. This is what makes
  // the app fully demonstrable without a backend and kills "Failed to fetch".
  if (DEMO_MODE) {
    try {
      return (await demoRequest(options.method || "GET", path, options.body, options.form, getToken())) as T;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        clearSession();
        if (!window.location.pathname.startsWith("/login")) {
          window.location.href = "/login?expired=1";
        }
      }
      throw e;
    }
  }
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (options.form) {
    body = options.form;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method || "GET",
    headers,
    body,
  });
  if (res.status === 401) {
    clearSession();
    if (!window.location.pathname.startsWith("/login")) {
      window.location.href = "/login?expired=1";
    }
    throw new ApiError(401, "Your session expired. Please log in again.");
  }
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return text ? (JSON.parse(text) as T) : (undefined as T);
}

export const get = <T,>(path: string) => api<T>(path);
export const post = <T,>(path: string, body?: unknown) =>
  api<T>(path, { method: "POST", body });
export const put = <T,>(path: string, body?: unknown) =>
  api<T>(path, { method: "PUT", body });
export const del = <T,>(path: string) => api<T>(path, { method: "DELETE" });

/* ---------- Shared domain types ---------- */

export interface UserOut {
  id: number;
  email: string;
  full_name: string;
  role: string;
  email_verified: boolean;
  is_active: boolean;
}

export interface Member {
  student_id: number;
  is_leader: boolean;
  student_name?: string | null;
  // Year of study comes from the student profile (FE/SE/TE/BE). Groups
  // carry no year column, so a group's year is derived from its members.
  student_year?: string | null;
  roll_number?: string | null;
  branch?: string | null;
  division?: string | null;
}

export interface Project {
  id: number;
  title: string;
  description: string;
  // Optional proposal detail fields (mentor redesign). Shown on the mentor
  // proposal detail when the student supplied them; never used to reject.
  problem_statement?: string | null;
  proposed_solution?: string | null;
  technologies?: string | null;
  expected_outcomes?: string | null;
  domain: string;
  status: "pending" | "under_review" | "approved" | "declined" | "rejected" | "not_selected";
  feedback?: string | null;
  similarity_score: number;
  group_id?: number | null;
  teacher_id: number;
  teacher_name?: string | null;
  team_name?: string | null;
  academic_year?: string | null;
  semester?: string | null;
  division?: string | null;
  batch?: string | null;
  source: string;
  is_historical: boolean;
  created_at: string;
  reviewed_at?: string | null;
  members: Member[];
}

export interface Milestone {
  id: number;
  project_id: number;
  phase: string;
  order_index: number;
  status: "not_started" | "in_progress" | "completed";
  notes?: string | null;
  updated_at: string;
  unlocks_at_week?: number | null;
  current_week?: number | null;
}

export interface Evaluation {
  id: number;
  project_id: number;
  criterion: string;
  max_marks: number;
  ai_suggested_score?: number | null;
  teacher_score?: number | null;
  comments?: string | null;
}

export interface GroupMember {
  student_id: number;
  is_leader: boolean;
  student_name?: string | null;
  // See Member: year of study from the student profile.
  student_year?: string | null;
  roll_number?: string | null;
  branch?: string | null;
  division?: string | null;
}

export interface Group {
  id: number;
  name: string;
  academic_year?: string | null;
  semester?: string | null;
  division?: string | null;
  batch: string;
  mentor_id?: number | null;
  mentor_name?: string | null;
  status: "draft" | "needs_review" | "active" | "archived";
  exception_approved: boolean;
  exception_reason?: string | null;
  created_at: string;
  members: GroupMember[];
}

export interface StudentProfile {
  id: number;
  roll_number?: string | null;
  branch?: string | null;
  year?: string | null;
  division?: string | null;
  batch?: string | null;
  skills: string[];
  interests: string[];
  github_url?: string | null;
  preferred_domains?: string[];
  experience_level?: string | null;
  preferred_technologies?: string[];
  user: UserOut;
}

export const PROPOSAL_DOMAINS = [
  "Artificial Intelligence & Machine Learning",
  "Web Development",
  "Mobile Application Development",
  "Internet of Things & Embedded Systems",
  "Data Science & Analytics",
  "Cybersecurity & Networks",
  "Other / Interdisciplinary",
];

export const ACADEMIC_YEARS = ["FE", "SE", "TE", "BE"];
export const DIFFICULTY_LEVELS = ["Beginner", "Intermediate", "Advanced"];

/** Curated SUGGESTION idea — never a historical or approved project. */
export interface ProjectIdea {
  id: number;
  title: string;
  description: string;
  domain: string;
  required_skills: string[];
  suggested_years: string[];
  difficulty: string;
  technologies: string[];
  learning_objectives: string[];
  tags: string[];
  is_active: boolean;
  created_by_id?: number | null;
}

export interface ScoreBreakdown {
  skills: number;
  domain: number;
  interests: number;
  year: number;
  difficulty: number;
}

export interface ScoredProjectIdea extends ProjectIdea {
  overall: number;
  breakdown: ScoreBreakdown;
  matching_skills: string[];
  missing_skills: string[];
  explanation: string;
  source: "suggestion";
}

export interface Teacher {
  id: number;
  department?: string | null;
  user: UserOut;
}

export interface Upload {
  id: number;
  project_id: number;
  version_number: number;
  uploaded_by_id: number;
  uploaded_by_name?: string | null;
  original_filename: string;
  file_count: number;
  total_size_bytes: number;
  file_manifest: { name: string; size: number; hash: string }[];
  notes?: string | null;
  files_added: string[];
  files_modified: string[];
  files_removed: string[];
  ai_progress_summary?: string | null;
  ai_progress_source?: string | null;
  ai_activity_level?: string | null;
  uploaded_at: string;
}

export interface SimilarProject {
  project_id: number;
  title: string;
  domain: string;
  description_similarity: number;
  code_similarity?: number | null;
  source?: string;
  // Mentor redesign: the similar-projects endpoint now returns these, so
  // the proposal detail can show TOP matches with year + description.
  academic_year?: string | null;
  semester?: string | null;
  description?: string | null;
  is_historical?: boolean;
}

export interface ProposalReview {
  id: number;
  project_id: number;
  reviewer_id?: number | null;
  reviewer_name?: string | null;
  status: string;
  feedback?: string | null;
  created_at: string;
}

export interface FinalEvaluationScore {
  criterion: string;
  score?: number | null;
}

export interface FinalEvaluation {
  id: number;
  project_id: number;
  teacher_id: number;
  status: "draft" | "submitted";
  overall_remarks?: string | null;
  submitted_at?: string | null;
  created_at: string;
  updated_at: string;
  scores: FinalEvaluationScore[];
  total: number;
  percent: number;
  total_max: number;
}

export interface FinalEvaluationDetail {
  criteria: string[];
  score_min: number;
  score_max: number;
  total_max: number;
  evaluation: FinalEvaluation | null;
}

export interface Notification {
  id: number;
  title: string;
  body?: string | null;
  kind: string;
  related_project_id?: number | null;
  is_read: boolean;
  created_at: string;
}

export interface Announcement {
  id: number;
  title: string;
  body: string;
  audience: string;
  audience_value?: string | null;
  created_by_id: number;
  is_active: boolean;
  created_at: string;
}
