/**
 * Demo Mode port of backend/app/services/recommendation_scoring.py.
 * The formulas MUST stay identical to the backend: same weights
 * (0.35/0.20/0.15/0.15/0.15), same neutral-50 rules, same difficulty
 * mapping, same alias/substring skill matching. Any change here must
 * be mirrored in the backend, and the demo-check factor-sum test guards
 * the weights on both sides.
 */
import type { ProjectIdea, ScoreBreakdown } from "../api";

export const REC_WEIGHTS = { skills: 0.35, domain: 0.20, interests: 0.15, year: 0.15, difficulty: 0.15 };
export const YEAR_ORDER = ["FE", "SE", "TE", "BE"];
export const DIFFICULTY_ORDER = ["Beginner", "Intermediate", "Advanced"];

const ALIASES: Record<string, string> = {
  js: "javascript", ml: "machine learning", ai: "artificial intelligence",
  cv: "computer vision", nlp: "natural language processing", db: "database",
  py: "python", ts: "typescript", reactjs: "react", node: "nodejs", "node.js": "nodejs",
};
const STOPWORDS = new Set(["a", "an", "the", "and", "or", "of", "to", "for", "in", "on", "with",
  "using", "use", "based", "build", "building", "system", "app", "application", "project",
  "that", "is", "are", "by", "from", "into"]);

export interface RecProfile {
  skills: string[];
  interests: string[];
  preferred_domains: string[];
  year?: string | null;
  experience_level?: string | null;
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9+#. ]/g, " ").trim();
}
function canonical(s: string): string {
  const n = norm(s);
  return ALIASES[n] ?? n;
}
function skillMatches(required: string, studentSkill: string): boolean {
  const r = canonical(required), s = canonical(studentSkill);
  if (!r || !s) return false;
  if (r === s) return true;
  if (r.length >= 3 && s.length >= 3 && (r.includes(s) || s.includes(r))) return true;
  const rt = new Set(r.split(" ").filter(Boolean)), st = new Set(s.split(" ").filter(Boolean));
  if (rt.size > 1 && [...rt].every((t) => st.has(t))) return true;
  if (st.size > 1 && [...st].every((t) => rt.has(t))) return true;
  return false;
}
function tokens(text: string): string[] {
  return norm(text).split(/[^a-z0-9]+/).filter((t) => t && !STOPWORDS.has(t));
}

function scoreSkills(studentSkills: string[], requiredSkills: string[]) {
  const required = (requiredSkills || []).filter((s) => s.trim());
  if (required.length === 0) return { score: 50, matching: [] as string[], missing: [] as string[] };
  const matching: string[] = [], missing: string[] = [];
  for (const req of required) {
    if ((studentSkills || []).some((s) => skillMatches(req, s))) matching.push(req);
    else missing.push(req);
  }
  return { score: Math.round((100 * matching.length) / required.length * 10) / 10, matching, missing };
}
function scoreDomain(prefs: string[], domain: string): number {
  const p = (prefs || []).map((d) => d.trim().toLowerCase()).filter(Boolean);
  if (p.length === 0) return 50;
  return p.includes(domain.trim().toLowerCase()) ? 100 : 20;
}
function scoreInterests(interests: string[], idea: ProjectIdea): number {
  const interestTokens: string[] = [];
  for (const item of interests || []) interestTokens.push(...tokens(item));
  if (interestTokens.length === 0) return 50;
  const ideaTokens = new Set<string>();
  for (const f of [...(idea.tags || []), idea.title, idea.description]) tokens(f).forEach((t) => ideaTokens.add(t));
  const overlap = interestTokens.filter((t) => ideaTokens.has(t)).length;
  return Math.round(Math.min(100, (100 * overlap) / interestTokens.length) * 10) / 10;
}
function scoreYear(year: string | null | undefined, suggested: string[]): number {
  const sug = (suggested || []).map((y) => y.trim().toUpperCase()).filter(Boolean);
  const y = (year || "").trim().toUpperCase();
  if (!YEAR_ORDER.includes(y) || sug.length === 0) return 50;
  if (sug.includes(y)) return 100;
  const dist = Math.min(...sug.filter((s) => YEAR_ORDER.includes(s)).map((s) => Math.abs(YEAR_ORDER.indexOf(y) - YEAR_ORDER.indexOf(s))));
  return ({ 1: 60, 2: 30, 3: 10 } as Record<number, number>)[dist] ?? 50;
}
function scoreDifficulty(studentLevel: string | null | undefined, ideaLevel: string): number {
  if (!studentLevel || !DIFFICULTY_ORDER.includes(studentLevel) || !DIFFICULTY_ORDER.includes(ideaLevel)) return 50;
  const diff = DIFFICULTY_ORDER.indexOf(ideaLevel) - DIFFICULTY_ORDER.indexOf(studentLevel);
  return ({ 0: 100, 1: 55, "-1": 75, 2: 25, "-2": 50 } as Record<number, number>)[diff] ?? 50;
}

export function scoreIdea(profile: RecProfile, idea: ProjectIdea) {
  const { score: skillsScore, matching, missing } = scoreSkills(profile.skills, idea.required_skills);
  const domainScore = scoreDomain(profile.preferred_domains, idea.domain);
  const interestScore = scoreInterests(profile.interests, idea);
  const yearScore = scoreYear(profile.year, idea.suggested_years);
  const difficultyScore = scoreDifficulty(profile.experience_level, idea.difficulty);
  const breakdown: ScoreBreakdown = { skills: skillsScore, domain: domainScore, interests: interestScore, year: yearScore, difficulty: difficultyScore };
  const overall = Math.round((REC_WEIGHTS.skills * skillsScore + REC_WEIGHTS.domain * domainScore + REC_WEIGHTS.interests * interestScore + REC_WEIGHTS.year * yearScore + REC_WEIGHTS.difficulty * difficultyScore) * 10) / 10;
  const parts: string[] = [];
  if (matching.length > 0) parts.push(`you already have ${matching.join(", ")}`);
  else parts.push("it introduces new skills for you");
  if (profile.preferred_domains.includes(idea.domain)) parts.push(`it is in ${idea.domain}, one of your preferred domains`);
  if (profile.year && idea.suggested_years.includes(profile.year)) parts.push(`it is suggested for ${profile.year} students`);
  let explanation = `This project is recommended because ${parts.join(" and ")}.`;
  if (missing.length > 0) explanation += ` Skills to learn first: ${missing.join(", ")}.`;
  if (profile.experience_level === "Beginner" && idea.difficulty === "Advanced") {
    explanation += " Skill gap note: this is an Advanced project and you are at Beginner level — treat it as a stretch goal and learn the missing skills above before starting, or pick an Intermediate idea first.";
  } else if (profile.experience_level && DIFFICULTY_ORDER.includes(profile.experience_level) && DIFFICULTY_ORDER.indexOf(idea.difficulty) > DIFFICULTY_ORDER.indexOf(profile.experience_level)) {
    explanation += " This is a stretch above your current level — plan extra time to learn the missing skills.";
  }
  return { overall, breakdown, matching_skills: matching, missing_skills: missing, explanation };
}

export function profileFromStudent(student: {
  skills?: string[]; interests?: string[]; preferred_domains?: string[];
  year?: string | null; experience_level?: string | null;
}): RecProfile {
  return {
    skills: student.skills || [], interests: student.interests || [],
    preferred_domains: student.preferred_domains || [],
    year: student.year ?? null, experience_level: student.experience_level ?? null,
  };
}
