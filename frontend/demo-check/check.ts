/**
 * Functional check for Demo Mode. Runs the demo store + router in Node with
 * an in-memory localStorage stub — no browser, no server, no fetch. If this
 * passes, the demo layer answers every page's requests locally.
 *
 * Run: npx esbuild demo-check/check.ts --bundle --platform=node --format=cjs \
 *        --outfile=/tmp/demo-check.cjs \
 *        --define:import.meta.env='{"VITE_DEMO_MODE":"true"}' && node /tmp/demo-check.cjs
 */
import { demoLogin, demoRegister, demoRequest } from "../src/lib/demo/router";
import { getDemoState, resetDemo } from "../src/lib/demo/store";
import { ApiError } from "../src/lib/api";

// In-memory localStorage stub (store.ts only touches it lazily, on first use).
const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => { mem.set(k, v); },
  removeItem: (k: string) => { mem.delete(k); },
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
} as Storage;

let passed = 0;
let failed = 0;
function ok(cond: unknown, label: string) {
  if (cond) { passed++; console.log(`  ok - ${label}`); }
  else { failed++; console.log(`  FAIL - ${label}`); }
}
async function req(method: string, path: string, token: string | null, body?: unknown, form?: FormData) {
  return demoRequest(method, path, body, form, token);
}
async function expectErr(p: Promise<unknown>, status: number, label: string) {
  try {
    await p;
    ok(false, `${label} (expected ${status}, got success)`);
  } catch (e) {
    ok(e instanceof ApiError && e.status === status, `${label} (got ${e instanceof ApiError ? e.status : e})`);
  }
}

async function main() {
  console.log("== Demo Mode functional check ==");
  resetDemo();

  console.log("-- 1. All four demo logins --");
  const admin = demoLogin("admin@demo.com", "Demo@123");
  const coord = demoLogin("coordinator@demo.com", "Demo@123");
  const mentor = demoLogin("mentor@demo.com", "Demo@123");
  const student = demoLogin("student@demo.com", "Demo@123");
  ok(admin.role === "admin" && coord.role === "coordinator" && mentor.role === "teacher" && student.role === "student", "four demo accounts log in with correct roles");
  await expectErr(Promise.resolve().then(() => demoLogin("student@demo.com", "wrong")), 401, "wrong password rejected");

  console.log("-- 2. Seed counts --");
  const seed = getDemoState();
  ok(seed.students.length === 39, `39 students (got ${seed.students.length})`);
  ok(seed.teachers.filter((t) => t.id !== 7).length === 6, "6 mentors");
  ok(seed.groups.length === 10, "10 groups");
  ok(seed.projects.filter((p) => p.is_historical).length === 20, "20 historical projects");
  ok(seed.projects.filter((p) => !p.is_historical).length === 10, "10 current proposals");
  ok(seed.announcements.length === 10, "10 announcements");

  console.log("-- 3. Admin dashboard + user management --");
  const analytics = await req("GET", "/admin/analytics", admin.access_token) as { users: { total: number }; projects: { total: number }; groups: { total: number } };
  ok(analytics.projects.total === 30 && analytics.groups.total === 10, "analytics computed from store");
  const newUser = await req("POST", "/admin/users", admin.access_token, { email: "demo.new@demo.com", full_name: "Demo New", role: "student", password: "Demo@1234", batch: "B1" }) as { id: number };
  const users = await req("GET", "/admin/users", admin.access_token) as { email: string }[];
  ok(users.some((u) => u.email === "demo.new@demo.com"), "admin-created user appears in user list");
  await req("PUT", `/admin/users/${newUser.id}/active?active=false`, admin.access_token);
  await expectErr(Promise.resolve().then(() => demoLogin("demo.new@demo.com", "Demo@1234")), 403, "deactivated user cannot log in");
  await req("PUT", `/admin/users/${newUser.id}/active?active=true`, admin.access_token);
  const teacher = await req("POST", "/teachers", admin.access_token, { email: "demo.faculty@demo.com", full_name: "Demo Faculty", department: "IT", password: "Demo@1234" }) as { id: number };
  const teachers = await req("GET", "/teachers", admin.access_token) as { id: number }[];
  ok(teachers.some((t) => t.id === teacher.id), "admin-created faculty appears in faculty list");
  const rosterBefore = await req("GET", "/roster", coord.access_token) as { id: number }[];
  const csv = new FormData();
  csv.append("file", new Blob(["email,full_name,role,year,branch,division,batch\nroster.new@demo.com,Roster New,student,TE,Computer Engineering,A,B1\n"], { type: "text/csv" }), "roster.csv");
  const imp = await req("POST", "/roster/import", admin.access_token, undefined, csv) as { created: number };
  ok(imp.created === 1, "CSV roster import creates an entry");
  const rosterAfter = await req("GET", "/roster", coord.access_token) as { id: number }[];
  ok(rosterAfter.length === rosterBefore.length + 1, "roster grows after import");

  console.log("-- 4. Student views --");
  const me = await req("GET", "/students/me", student.access_token) as { user: { full_name: string }; batch: string; skills: string[] };
  ok(me.user.full_name === "Aarav Sharma" && me.batch === "B1", "student profile loads");
  const myGroups = await req("GET", "/groups/mine", student.access_token) as { name: string }[];
  ok(myGroups.length === 1 && myGroups[0].name === "Alpha Coders", "student sees own group");
  const myProjects = await req("GET", "/projects", student.access_token) as { title: string; status: string }[];
  ok(myProjects.some((p) => p.title === "AI-Powered Study Planner" && p.status === "approved"), "student sees own approved project");
  const gallery = await req("GET", "/projects/gallery", null) as { title: string; is_historical: boolean }[];
  ok(gallery.length === 25 && gallery.filter((g) => g.is_historical).length === 20
    && gallery.some((g) => g.title === "AI-Powered Study Planner"),
    "public gallery returns all approved (20 historical + 5 current) without a token");
  const archive = await req("GET", "/projects/gallery?is_historical=true", null) as { is_historical: boolean }[];
  ok(archive.length === 20 && archive.every((g) => g.is_historical),
    "student Projects page filter: historical-only gallery returns just the 20 archive projects");
  const recs = await req("GET", "/recommendations", student.access_token) as { reason: string; source: string; match_score: number }[];
  ok(recs.length > 0 && !!recs[0].reason && !!recs[0].source && typeof recs[0].match_score === "number", "recommendations computed with reasons and match_score");
  const notes = await req("GET", "/notifications/mine?limit=5", student.access_token) as { is_read: boolean }[];
  ok(notes.length === 3, "student notifications load");
  const similar = await req("GET", "/projects/21/similar", student.access_token) as { project_id: number; description_similarity: number }[];
  ok(Array.isArray(similar) && similar.every((s) => s.description_similarity > 0), "similarity returns backend-shaped scored array");
  const overview = await req("GET", "/academic/overview", admin.access_token) as { groups_by_batch: Record<string, unknown>; total_groups: number };
  ok(!!overview.groups_by_batch && overview.total_groups === 10, "academic overview includes groups_by_batch (Structure page no longer crashes)");
  const viva = await req("GET", "/projects/21/viva", student.access_token) as { questions: string[]; project_title: string };
  ok(viva.questions.length === 5 && viva.project_title === "AI-Powered Study Planner", "viva questions grounded in project");

  console.log("-- 5. Student profile edit + group proposal workflow + week lock --");
  await req("PUT", "/students/me", student.access_token, { skills: ["Python", "React", "Go"] });
  const me2 = await req("GET", "/students/me", student.access_token) as { skills: string[] };
  ok(me2.skills.includes("Go"), "profile edit persists");
  // Aarav's group (Alpha Coders) already has an approved proposal, so any
  // further submission is blocked even for the leader.
  await expectErr(req("POST", "/projects", student.access_token, { title: "Too Late", description: "A group with an approved proposal cannot submit more.", domain: "Web Development" }), 400, "submission blocked once a proposal is approved");
  // NextGen (group 10, draft, 2 members, mentor Vikram Shah) has only a
  // rejected proposal, so its leader can submit. Zoya Khan is its leader.
  const zoya = demoLogin("zoya.khan@demo.com", "Demo@123");
  const arjun = demoLogin("arjun.nair@demo.com", "Demo@123");
  const vikram = demoLogin("vikram.shah@demo.com", "Demo@123");
  await expectErr(req("POST", "/projects", arjun.access_token, { title: "Non Leader", description: "Only the leader submits.", domain: "Web Development" }), 403, "non-leader cannot submit a proposal");
  // Similarity check: a near-copy of a historical project must match it,
  // and checking must not create a proposal.
  const beforeCount = (await req("GET", "/projects", zoya.access_token) as unknown[]).length;
  const sim = await req("POST", "/projects/similarity-check", zoya.access_token, { title: "Smart Attendance using Face Recognition", description: "Automated classroom attendance using facial recognition with a teacher dashboard and daily reports", domain: "Artificial Intelligence & Machine Learning" }) as { results: { title: string; description_similarity: number }[]; warning: string | null };
  ok(sim.results.length > 0 && sim.results[0].title === "Smart Attendance System using Face Recognition" && sim.results[0].description_similarity > 0,
    "similarity check returns real historical matches with percentages");
  const afterCount = (await req("GET", "/projects", zoya.access_token) as unknown[]).length;
  ok(beforeCount === afterCount, "similarity check does not submit a proposal");
  await expectErr(req("POST", "/projects", zoya.access_token, { title: "Bad Domain", description: "Free-text domains are refused.", domain: "AI/ML" }), 400, "proposal domain must be one of the seven fixed domains");
  const capA = await req("POST", "/projects", zoya.access_token, { title: "NextGen Cap A", description: "First group proposal.", domain: "Web Development" }) as { id: number; status: string; teacher_id: number; members: { student_id: number; is_leader: boolean }[] };
  ok(capA.status === "pending" && capA.teacher_id === 4 && capA.members.length === 2 && capA.members.some((m) => m.student_id === 36 && m.is_leader),
    "leader submission auto-attaches the group's mentor and all members");
  await req("POST", "/projects", zoya.access_token, { title: "NextGen Cap B", description: "Second group proposal.", domain: "Web Development" });
  await req("POST", "/projects", zoya.access_token, { title: "NextGen Cap C", description: "Third group proposal.", domain: "Web Development" });
  await expectErr(req("POST", "/projects", zoya.access_token, { title: "NextGen Cap D", description: "Fourth group proposal.", domain: "Web Development" }), 400, "fourth proposal refused (cap is 3 per group)");
  await expectErr(req("PUT", `/projects/${capA.id}`, zoya.access_token, { title: "Edited" }), 400, "pending proposal cannot be resubmitted (only declined)");
  // Approving one closes the others as not_selected, and blocks the group.
  await req("POST", `/projects/${capA.id}/review`, vikram.access_token, { action: "approve", feedback: "Approved for NextGen." });
  const mineAfter = await req("GET", "/projects", zoya.access_token) as { id: number; title: string; status: string; feedback: string | null }[];
  const capB = mineAfter.find((p) => p.title === "NextGen Cap B");
  const capC = mineAfter.find((p) => p.title === "NextGen Cap C");
  ok(capB?.status === "not_selected" && capC?.status === "not_selected" && !!capB?.feedback,
    "approving one proposal marks the group's other proposals not_selected");
  const arjunView = await req("GET", "/projects", arjun.access_token) as { title: string; status: string }[];
  ok(arjunView.some((p) => p.title === "NextGen Cap A" && p.status === "approved"),
    "all group members can view proposal statuses");
  await expectErr(req("POST", "/projects", zoya.access_token, { title: "After Approval", description: "Blocked.", domain: "Web Development" }), 400, "no submissions after approval");
  const milestones = await req("GET", "/projects/21/milestones", student.access_token) as { id: number; status: string; unlocks_at_week: number }[];
  const locked = milestones.find((m) => (m.unlocks_at_week || 1) > 8);
  ok(!!locked, "a future-week milestone exists for the lock test");
  if (locked) await expectErr(req("PUT", `/projects/21/milestones/${locked.id}`, student.access_token, { status: "completed" }), 400, "student blocked by milestone week lock");
  const kunal = demoLogin("kunal.jadhav@demo.com", "Demo@123");
  if (locked) {
    const unlocked = await req("PUT", `/projects/21/milestones/${locked.id}`, mentor.access_token, { status: "completed" }) as { status: string };
    ok(unlocked.status === "completed", "assigned mentor bypasses week lock");
    await expectErr(req("PUT", `/projects/21/milestones/${locked.id}`, kunal.access_token, { status: "completed" }), 403, "unassigned mentor cannot update milestones");
  }

  console.log("-- 6. Mentor review creates milestones + rubric --");
  const pending = await req("GET", "/projects?status=pending", kunal.access_token) as { id: number; title: string }[];
  const ar = pending.find((p) => p.title === "AR Campus Navigation");
  ok(!!ar, "mentor sees pending proposal for their group");
  if (ar) {
    await req("POST", `/projects/${ar.id}/review`, kunal.access_token, { action: "approve", feedback: "Good scope, approved." });
    const ms = await req("GET", `/projects/${ar.id}/milestones`, kunal.access_token) as unknown[];
    const ev = await req("GET", `/projects/${ar.id}/evaluations`, kunal.access_token) as unknown[];
    ok(ms.length === 6 && ev.length === 6, "approval seeds 6 milestones + 6 rubric criteria");
    const first = (ev as { id: number; max_marks: number }[])[0];
    const scored = await req("PUT", `/projects/${ar.id}/evaluations/${first.id}`, kunal.access_token, { teacher_score: first.max_marks, comments: "Excellent" }) as { teacher_score: number };
    ok(scored.teacher_score === first.max_marks, "evaluation score saves");
    await expectErr(req("PUT", `/projects/${ar.id}/evaluations/${first.id}`, kunal.access_token, { teacher_score: 999 }), 400, "score above max rejected");
  }

  console.log("-- 7. Coordinator: group create, mentor assign, exception, publish, announcement --");
  const group = await req("POST", "/groups", coord.access_token, { name: "Demo Test Group", batch: "B1", division: "A", member_student_ids: [38, 39] }) as { id: number; status: string };
  ok(group.status === "needs_review", "incomplete group starts as needs_review");
  await req("PUT", `/groups/${group.id}/mentor`, coord.access_token, { mentor_id: 5 });
  await req("PUT", `/groups/${group.id}/exception`, coord.access_token, { approve: true, reason: "Demo exception" });
  const published = await req("POST", `/groups/${group.id}/publish`, coord.access_token) as { status: string };
  ok(published.status === "active", "exception-approved group publishes");
  const ann = await req("POST", "/announcements", coord.access_token, { title: "Demo announcement", body: "Testing the announcement flow.", audience: "all" }) as { id: number };
  const anns = await req("GET", "/announcements", student.access_token) as { id: number }[];
  ok(anns.some((a) => a.id === ann.id), "published announcement visible to students");
  await expectErr(req("POST", "/announcements", admin.access_token, { title: "Admin announcement", body: "Should be refused.", audience: "all" }), 403, "admin cannot publish announcements (coordinator-only)");
  const reports = await req("GET", "/coordinator/reports", coord.access_token) as { milestone_progress_percent: number; projects: unknown[] }[];
  ok(reports.length >= 11 && reports.every((r) => typeof r.milestone_progress_percent === "number"), "coordinator reports shape ok");
  const workload = await req("GET", "/coordinator/workload", coord.access_token) as { name: string; group_count: number }[];
  ok(workload.length === 7 && workload.some((w) => w.name === "Demo Faculty"), "workload covers seed mentors plus faculty created earlier in this run");

  console.log("-- 8. Uploads --");
  const upForm = new FormData();
  upForm.append("file", new Blob(["fake zip content"], { type: "application/zip" }), "demo.zip");
  upForm.append("notes", "Demo upload");
  const up = await req("POST", "/projects/21/uploads", student.access_token, undefined, upForm) as { version_number: number };
  ok(up.version_number === 3, "upload creates next version (v3 after seed v1+v2)");
  const ups = await req("GET", "/projects/21/uploads", student.access_token) as { version_number: number }[];
  ok(ups.length === 3, "upload history grows");

  console.log("-- 9. Admin-created students only + persistence across 'refresh' --");
  await expectErr(Promise.resolve().then(() => demoRegister({ email: "fresh@demo.com", password: "Fresh@123", full_name: "Fresh Student", role: "student", batch: "B1" })), 400, "student self-registration refused");
  await req("POST", "/admin/users", admin.access_token, { email: "fresh@demo.com", password: "Fresh@123", full_name: "Fresh Student", role: "student", batch: "B1" });
  const freshLogin = demoLogin("fresh@demo.com", "Fresh@123");
  ok(freshLogin.role === "student", "admin-created student can log in");
  const stored = JSON.parse(mem.get("ape_demo_state_v1") || "{}") as { groups: { name: string }[]; users: { email: string }[] };
  ok(stored.groups.some((g) => g.name === "Demo Test Group") && stored.users.some((u) => u.email === "fresh@demo.com"), "mutations persisted to localStorage");

  console.log("-- 10. Single replaceable coordinator --");
  await expectErr(req("POST", "/admin/users", admin.access_token, { email: "second.coord@demo.com", password: "Second@123", full_name: "Second Coordinator", role: "coordinator" }), 400, "second coordinator refused");
  const teachersNow = await req("GET", "/teachers", admin.access_token) as { id: number; user: { id: number; full_name: string } }[];
  const neha = teachersNow.find((t) => t.user.full_name === "Dr. Neha Kulkarni")!;
  const appointed = await req("PUT", "/admin/coordinator", admin.access_token, { user_id: neha.user.id }) as { id: number; role: string };
  ok(appointed.role === "coordinator", "faculty member promoted to coordinator");
  const coords = await req("GET", "/admin/users?role=coordinator", admin.access_token) as { id: number; is_active: boolean }[];
  ok(coords.filter((c) => c.is_active).length === 1 && coords.some((c) => c.id === neha.user.id), "exactly one active coordinator after replacement");
  const teachersAfter = await req("GET", "/teachers", admin.access_token) as { user: { full_name: string } }[];
  ok(teachersAfter.some((t) => t.user.full_name === "Karan Mehta"), "previous coordinator demoted to faculty");

  console.log("-- 11. Reset restores the seed --");
  resetDemo();
  const fresh = getDemoState();
  ok(fresh.groups.length === 10 && !fresh.groups.some((g) => g.name === "Demo Test Group"), "reset restores 10 seed groups");

  console.log("-- 12. Mentor scoping, review, resubmit rules, milestones, documents --");
  const nehaT = demoLogin("mentor@demo.com", "Demo@123");
  const nehaGroups = await req("GET", "/groups", nehaT.access_token) as { id: number; name: string; mentor_id: number }[];
  ok(nehaGroups.length === 2 && nehaGroups.every((g) => g.mentor_id === 1), "mentor sees only assigned groups");
  const nehaProjects = await req("GET", "/projects", nehaT.access_token) as { id: number; teacher_id: number }[];
  ok(nehaProjects.length > 0 && nehaProjects.every((p) => p.teacher_id === 1), "mentor sees only assigned proposals");
  const nehaMilestones = await req("GET", "/projects/21/milestones", nehaT.access_token) as { phase: string }[];
  ok(nehaMilestones.length === 6, "assigned mentor reads milestones");
  const kunalT = demoLogin("kunal.jadhav@demo.com", "Demo@123");
  await expectErr(req("GET", "/projects/21/milestones", kunalT.access_token), 403, "unassigned mentor cannot read milestones");
  const rohanT = demoLogin("rohan.deshmukh@demo.com", "Demo@123");
  const docs = await req("GET", "/projects/22/uploads", rohanT.access_token) as { version_number: number }[];
  ok(docs.length === 2, "assigned mentor reads uploaded documents");
  await expectErr(req("GET", "/projects/22/uploads", nehaT.access_token), 403, "unassigned mentor cannot read documents");
  const zoyaT = demoLogin("zoya.khan@demo.com", "Demo@123");
  const fresh2 = await req("POST", "/projects", zoyaT.access_token, { title: "Campus Lost & Found Portal", description: "Report and claim lost items on campus with photo matching.", domain: "Web Development" }) as { id: number; status: string };
  ok(fresh2.status === "pending", "leader can submit a new proposal for a group without approval");
  const vikramT = demoLogin("vikram.shah@demo.com", "Demo@123");
  await req("POST", `/projects/${fresh2.id}/review`, vikramT.access_token, { status: "declined", feedback: "Narrow the scope to one hostel block first." });
  const resub = await req("PUT", `/projects/${fresh2.id}`, zoyaT.access_token, { title: "Campus Lost & Found Portal", description: "Report and claim lost items in one hostel block, with photo matching.", domain: "Web Development" }) as { status: string };
  ok(resub.status === "pending", "declined proposal can be resubmitted by the group leader");
  await expectErr(req("PUT", "/projects/30", zoyaT.access_token, { title: "Quiz App v2", description: "Another quiz app.", domain: "Web Development" }), 400, "rejected proposal cannot be resubmitted");
  await expectErr(req("POST", "/groups/1/members", nehaT.access_token, { student_id: 39 }), 403, "mentor cannot add students to a group");

  console.log("-- 13. Mentor redesign: multi-year filters, similarity top-4, review history, milestone create, final evaluation, notifications --");
  // Multi-year supervision: Neha mentors Alpha Coders (TE) + Data Dynamos (SE).
  const nehaYearGroups = await req("GET", "/groups?year_of_study=TE", nehaT.access_token) as { id: number }[];
  ok(nehaYearGroups.length === 1 && nehaYearGroups[0].id === 1, "year filter TE returns only Neha's TE group");
  const nehaSEGroups = await req("GET", "/groups?year_of_study=SE", nehaT.access_token) as { id: number }[];
  ok(nehaSEGroups.length === 1 && nehaSEGroups[0].id === 7, "year filter SE returns only Neha's SE group");
  ok(nehaGroups[0] && (await req("GET", "/groups", nehaT.access_token) as { members: { student_year: string }[] }[])
    .every((g) => g.members.every((m) => !!m.student_year)), "group members carry year of study");
  const nehaSEProjects = await req("GET", "/projects?year_of_study=SE", nehaT.access_token) as { id: number }[];
  ok(nehaSEProjects.length === 1 && nehaSEProjects[0].id === 27, "project year filter SE returns Neha's SE proposal");
  const nehaGroup7 = await req("GET", "/projects?group_id=7", nehaT.access_token) as { group_id: number }[];
  ok(nehaGroup7.length === 1 && nehaGroup7.every((p) => p.group_id === 7), "group_id filter returns only that group's proposals");

  // Similarity: TOP 4 historical matches with year + description, ranked; unassigned mentor blocked.
  const top4 = await req("GET", "/projects/21/similar?limit=4&historical_only=true", nehaT.access_token) as
    { project_id: number; description_similarity: number; academic_year: string | null; description: string | null; is_historical: boolean }[];
  ok(top4.length <= 4 && top4.every((s) => s.is_historical && s.description_similarity > 0 && !!s.academic_year && !!s.description),
    "similar top-4: historical only, scored, with year + description");
  ok(top4.every((s, i) => i === 0 || top4[i - 1].description_similarity >= s.description_similarity), "similar top-4 ranked highest first");
  await expectErr(req("GET", "/projects/21/similar?limit=4&historical_only=true", kunalT.access_token), 403, "unassigned mentor cannot read similar projects");

  // Review history: decline requires feedback; history survives resubmission.
  const rahulT = demoLogin("rahul.deshpande@demo.com", "Demo@123");
  const dyn = await req("POST", "/projects", rahulT.access_token, { title: "Hostel Mess Feedback Board", description: "A board where hostel residents rate daily mess meals and suggest menu changes.", domain: "Web Development" }) as { id: number; status: string };
  ok(dyn.status === "pending", "second Data Dynamos proposal submits");
  await expectErr(req("POST", `/projects/${dyn.id}/review`, nehaT.access_token, { status: "declined" }), 400, "decline without feedback refused");
  await req("POST", `/projects/${dyn.id}/review`, nehaT.access_token, { status: "declined", feedback: "Narrow it to one hostel's mess first." });
  const reviewsBefore = await req("GET", `/projects/${dyn.id}/reviews`, nehaT.access_token) as { status: string; feedback: string }[];
  ok(reviewsBefore.length === 1 && reviewsBefore[0].status === "declined" && reviewsBefore[0].feedback === "Narrow it to one hostel's mess first.", "decline recorded in review history");
  await req("PUT", `/projects/${dyn.id}`, rahulT.access_token, { title: "Hostel Mess Feedback Board", description: "A board where one hostel's residents rate daily mess meals and suggest menu changes.", domain: "Web Development" });
  const reviewsAfter = await req("GET", `/projects/${dyn.id}/reviews`, nehaT.access_token) as { status: string }[];
  ok(reviewsAfter.length === 1 && reviewsAfter[0].status === "declined", "review history preserved across resubmission");

  // Milestone create: assigned mentor can add, unassigned cannot, pending project cannot.
  const added = await req("POST", "/projects/21/milestones", nehaT.access_token, { phase: "Final demo rehearsal", notes: "Practice run before the viva." }) as { phase: string; order_index: number };
  ok(added.phase === "Final demo rehearsal", "mentor adds a custom milestone");
  const msAfter = await req("GET", "/projects/21/milestones", nehaT.access_token) as { phase: string }[];
  ok(msAfter.length === 7 && msAfter.some((m) => m.phase === "Final demo rehearsal"), "milestone list grows to 7");
  await expectErr(req("POST", "/projects/21/milestones", kunalT.access_token, { phase: "Nope" }), 403, "unassigned mentor cannot add milestones");
  await expectErr(req("POST", "/projects/27/milestones", nehaT.access_token, { phase: "Too early" }), 400, "milestones cannot be added before approval");

  // Final evaluation: criteria, draft, submit with computed total, scoping, validation.
  const feDetail = await req("GET", "/projects/21/final-evaluation", nehaT.access_token) as
    { criteria: string[]; total_max: number; evaluation: { status: string; scores: { criterion: string; score: number | null }[] } | null };
  ok(feDetail.criteria.length === 7 && feDetail.total_max === 70 && feDetail.evaluation?.status === "draft",
    "final evaluation detail: 7 criteria, total 70, seeded draft present");
  const feDraft = await req("PUT", "/projects/21/final-evaluation", nehaT.access_token,
    { scores: { Documentation: 8 }, submit: false }) as { status: string; total: number };
  ok(feDraft.status === "draft" && feDraft.total === 23, "draft save keeps draft status and recomputes total");
  const feSubmitted = await req("PUT", "/projects/21/final-evaluation", nehaT.access_token,
    { scores: { "Problem Definition": 8, Innovation: 7, "Technical Implementation": 8, Functionality: 8, Complexity: 7, Documentation: 8, Presentation: 9 }, submit: true }) as
    { status: string; total: number; percent: number };
  ok(feSubmitted.status === "submitted" && feSubmitted.total === 55 && feSubmitted.percent === 78.6,
    "final submit totals 55/70 (78.6%)");
  const feList = await req("GET", "/projects/final-evaluations", nehaT.access_token) as { project_id: number; teacher_id: number; status: string }[];
  ok(feList.some((e) => e.project_id === 21 && e.status === "submitted") && feList.every((e) => e.teacher_id === 1),
    "mentor final-evaluation list is own-groups only and includes the submission");
  await expectErr(req("PUT", "/projects/21/final-evaluation", kunalT.access_token, { scores: { Innovation: 5 } }), 403, "unassigned mentor cannot evaluate");
  await expectErr(req("PUT", "/projects/27/final-evaluation", nehaT.access_token, { scores: { Innovation: 5 }, submit: true }), 400, "final evaluation requires an approved project");
  await expectErr(req("PUT", "/projects/21/final-evaluation", nehaT.access_token, { scores: { Innovation: 11 } }), 400, "score above 10 refused");
  await expectErr(req("PUT", "/projects/21/final-evaluation", nehaT.access_token, { scores: { "Not a criterion": 5 } }), 400, "unknown criterion refused");

  // Notifications: unread-only + kind filters, mark read, mark all read.
  const nehaNotes = await req("GET", "/notifications/mine?unread_only=true", nehaT.access_token) as { is_read: boolean }[];
  ok(nehaNotes.every((n) => !n.is_read), "unread-only returns only unread notifications");
  const nehaUploads = await req("GET", "/notifications/mine?kind=upload", nehaT.access_token) as { kind: string }[];
  ok(nehaUploads.every((n) => n.kind === "upload"), "kind filter returns only uploads");
  const allMine = await req("GET", "/notifications/mine?limit=200", nehaT.access_token) as { id: number; is_read: boolean }[];
  if (allMine.length > 0) {
    await req("PUT", `/notifications/${allMine[0].id}/read`, nehaT.access_token, {});
    const afterOne = await req("GET", "/notifications/mine?limit=200", nehaT.access_token) as { id: number; is_read: boolean }[];
    ok(afterOne.find((n) => n.id === allMine[0].id)?.is_read === true, "single notification marked read");
  }
  await req("PUT", "/notifications/read-all", nehaT.access_token, {});
  const unreadAfterAll = await req("GET", "/notifications/mine?unread_only=true", nehaT.access_token) as unknown[];
  ok(unreadAfterAll.length === 0, "mark all read clears the unread list");

  console.log("-- 14. Recommendation engine: suggestions only, weighted scoring, catalogue CRUD --");
  const seed14 = getDemoState();
  ok(seed14.recommendationIdeas.length === 25, `25 curated ideas (got ${seed14.recommendationIdeas.length})`);
  ok(new Set(seed14.recommendationIdeas.map((i) => i.domain)).size === 7, "ideas span all 7 domains");
  ok(new Set(seed14.recommendationIdeas.flatMap((i) => i.suggested_years)).size === 4, "ideas span all 4 years");
  ok(new Set(seed14.recommendationIdeas.map((i) => i.difficulty)).size === 3, "ideas span all 3 difficulties");
  ok(seed14.recommendationIdeas.every((i) => !seed14.projects.some((p) => p.title === i.title) || i.title === "Smart Attendance System with Face Recognition" || i.title === "Campus Event Management Portal" || i.title === "Expense Tracker Mobile App"),
    "ideas are suggestions, not a copy of the historical archive (title overlaps are generic topics, ids differ)");
  type Scored = { id: number; title: string; overall: number; source: string; breakdown: { skills: number; domain: number; interests: number; year: number; difficulty: number }; matching_skills: string[]; missing_skills: string[]; explanation: string };
  const student14 = demoLogin("student@demo.com", "Demo@123");
  const ideas8 = await req("GET", "/recommendations/ideas", student14.access_token) as Scored[];
  ok(ideas8.length === 8, "default limit returns 8 ideas");
  ok(ideas8.every((r) => r.source === "suggestion" && !!r.explanation && !!r.breakdown), "every idea is labelled a suggestion with explanation + breakdown");
  ok(ideas8.every((r, i) => i === 0 || ideas8[i - 1].overall >= r.overall), "ideas ranked highest overall first");
  ok(ideas8.every((r) => Math.abs(0.35 * r.breakdown.skills + 0.20 * r.breakdown.domain + 0.15 * r.breakdown.interests + 0.15 * r.breakdown.year + 0.15 * r.breakdown.difficulty - r.overall) <= 0.15),
    "factor breakdown sums to overall within rounding (0.35/0.20/0.15/0.15/0.15)");
  ok(ideas8.every((r) => r.matching_skills.every((s) => !r.missing_skills.includes(s))), "missing skills never appear in matching skills");
  const ideas5 = await req("GET", "/recommendations/ideas?limit=5", student14.access_token) as Scored[];
  ok(ideas5.length === 5, "limit=5 respected");
  // Hand-checked Aarav case: TE, Beginner, Python/Node.js/Flutter, interests
  // computer vision + IoT, prefers AI/ML. Smart Attendance (Python/OpenCV/ML,
  // TE+BE, Intermediate, AI/ML, computer-vision tags) scores:
  // skills 33.3, domain 100, interests 66.7, year 100, difficulty 55 ->
  // 0.35*33.3 + 0.20*100 + 0.15*66.7 + 0.15*100 + 0.15*55 = 64.9.
  const attendance = ideas8.find((r) => r.title === "Smart Attendance System with Face Recognition")
    || (await req("GET", "/recommendations/ideas?limit=10", student14.access_token) as Scored[]).find((r) => r.title === "Smart Attendance System with Face Recognition");
  ok(!!attendance && attendance.breakdown.skills === 33.3 && attendance.breakdown.domain === 100
    && attendance.breakdown.interests === 66.7 && attendance.breakdown.year === 100
    && attendance.breakdown.difficulty === 55 && attendance.overall === 64.9,
    `Aarav x Smart Attendance hand-computed 64.9 (got ${attendance?.overall})`);
  // Incomplete profile (Ira, student 38): no skills/interests/domains/level.
  const ira = demoLogin("ira.choudhary@demo.com", "Demo@123");
  const iraMe = await req("GET", "/students/me", ira.access_token) as { skills: string[]; interests: string[]; experience_level: string | null };
  ok(iraMe.skills.length === 0 && iraMe.interests.length === 0 && !iraMe.experience_level, "incomplete demo profile has no skills/interests/level");
  const iraIdeas = await req("GET", "/recommendations/ideas", ira.access_token) as Scored[];
  ok(iraIdeas.length === 8 && iraIdeas.every((r) => r.breakdown.interests === 50 && r.breakdown.difficulty === 50),
    "incomplete profile still returns results with neutral 50 interest/difficulty scores (no 400)");
  // Changing skills changes results; changing year changes ranking.
  const beforeIds = ideas8.map((r) => `${r.id}:${r.overall}`).join(",");
  await req("PUT", "/students/me", student14.access_token, { skills: ["Arduino", "C++"] });
  const afterSkill = await req("GET", "/recommendations/ideas", student14.access_token) as Scored[];
  ok(afterSkill.map((r) => `${r.id}:${r.overall}`).join(",") !== beforeIds, "changing skills changes recommendation results");
  await req("PUT", "/students/me", student14.access_token, { skills: ["Python", "Node.js", "Flutter"] });
  // Student cannot change their own year.
  await req("PUT", "/students/me", student14.access_token, { year: "BE" });
  const meAfterYear = await req("GET", "/students/me", student14.access_token) as { year: string };
  ok(meAfterYear.year === "TE", "student PUT year is ignored (year stays TE)");
  const beforeYear = (await req("GET", "/recommendations/ideas", student14.access_token) as Scored[]).map((r) => `${r.id}:${r.overall}`).join(",");
  const admin14 = demoLogin("admin@demo.com", "Demo@123");
  await req("PUT", "/admin/students/1", admin14.access_token, { year: "FE" });
  const afterYear = (await req("GET", "/recommendations/ideas", student14.access_token) as Scored[]).map((r) => `${r.id}:${r.overall}`).join(",");
  ok(beforeYear !== afterYear, "admin year change changes recommendation ranking");
  await req("PUT", "/admin/students/1", admin14.access_token, { year: "TE" });
  // Beginner vs advanced: an Advanced demo student ranks differently.
  const adv = demoLogin("rohan.patel@demo.com", "Demo@123");
  const advIdeas = await req("GET", "/recommendations/ideas", adv.access_token) as Scored[];
  const baseIdeas = await req("GET", "/recommendations/ideas", student14.access_token) as Scored[];
  ok(advIdeas.map((r) => r.id).join(",") !== baseIdeas.map((r) => r.id).join(","), "beginner vs advanced students get different rankings");
  // Catalogue CRUD role rules + deactivation excludes from student results.
  await expectErr(req("POST", "/recommendation-ideas", student14.access_token, { title: "Nope", description: "x", domain: "Web Development" }), 403, "student cannot create catalogue ideas");
  await expectErr(req("POST", "/recommendation-ideas", mentor.access_token, { title: "Nope", description: "x", domain: "Web Development" }), 403, "mentor cannot create catalogue ideas");
  await expectErr(req("POST", "/recommendation-ideas", admin14.access_token, { title: "Bad", description: "x", domain: "Not a domain" }), 400, "bad catalogue domain refused");
  const created = await req("POST", "/recommendation-ideas", admin14.access_token, {
    title: "Demo Perfect Match Idea", description: "A python computer vision app for data analysis.",
    domain: "Artificial Intelligence & Machine Learning", required_skills: ["Python"],
    suggested_years: ["TE"], difficulty: "Beginner", technologies: ["Python"],
    learning_objectives: ["Learn"], tags: ["computer vision", "iot"],
  }) as { id: number };
  const withNew = await req("GET", "/recommendations/ideas", student14.access_token) as Scored[];
  ok(withNew.some((r) => r.id === created.id && r.overall === 100), "new perfectly-matching idea scores 100 and surfaces for the student");
  await req("PUT", `/recommendation-ideas/${created.id}`, coord.access_token, { difficulty: "Intermediate" });
  const edited = (await req("GET", "/recommendation-ideas?include_inactive=true", admin14.access_token) as { id: number; difficulty: string }[]).find((i) => i.id === created.id);
  ok(edited?.difficulty === "Intermediate", "coordinator can edit catalogue ideas");
  await req("DELETE", `/recommendation-ideas/${created.id}`, admin14.access_token);
  const afterDeact = await req("GET", "/recommendations/ideas", student14.access_token) as Scored[];
  ok(!afterDeact.some((r) => r.id === created.id), "deactivated idea excluded from student recommendations");
  await expectErr(req("GET", `/recommendations/ideas/${created.id}`, student14.access_token), 404, "deactivated idea detail returns 404");

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => { console.error("check crashed:", e); process.exit(1); });
