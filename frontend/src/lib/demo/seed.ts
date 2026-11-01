/**
 * Centralized demo data. This is the ONLY place demo records live —
 * no page hardcodes its own demo data. Everything is fictional and
 * clearly flagged as demonstration data by the Demo Mode banner.
 *
 * Relationships are kept consistent on purpose:
 * - every grouped student belongs to exactly one group, matching batch
 * - every group has a mentor (mentors supervise several groups)
 * - every current project belongs to a group (members = group members)
 * - evaluations/milestones/uploads only reference existing projects
 * - historical projects are supervised by a login-disabled archive teacher
 */
import type {
  Announcement, Evaluation, FinalEvaluation, Group, Milestone, Notification, Project,
  ProjectIdea, ProposalReview, StudentProfile, Teacher, Upload, UserOut,
} from "../api";
import { RECOMMENDATION_IDEAS } from "./recommendationIdeas";

export interface DemoUser extends UserOut {
  /** Demo-only: stored locally in plain text for demo login. Never do this in production. */
  password?: string;
}

export interface DemoNotification extends Notification {
  user_id: number;
}

export interface RosterEntry {
  id: number;
  email: string;
  full_name?: string | null;
  role: string;
  year?: string | null;
  branch?: string | null;
  division?: string | null;
  batch?: string | null;
  imported_from?: string | null;
  created_at: string;
}

export interface DemoState {
  version: 1;
  users: DemoUser[];
  students: StudentProfile[];
  teachers: Teacher[];
  projects: Project[];
  groups: Group[];
  roster: RosterEntry[];
  announcements: Announcement[];
  notifications: DemoNotification[];
  milestones: Record<number, Milestone[]>;
  evaluations: Record<number, Evaluation[]>;
  uploads: Record<number, Upload[]>;
  // Mentor redesign: preserved review history + mentor final evaluations.
  // Pre-redesign persisted states lack these — the store backfills them.
  proposalReviews: ProposalReview[];
  finalEvaluations: FinalEvaluation[];
  // Recommendation catalogue (suggestions only, never historical projects).
  recommendationIdeas: ProjectIdea[];
  nextId: number;
}

const NOW = "2026-10-30T10:00:00";
const RUBRIC: { criterion: string; max_marks: number }[] = [
  { criterion: "Innovation", max_marks: 20 },
  { criterion: "Functionality", max_marks: 25 },
  { criterion: "Code Quality", max_marks: 20 },
  { criterion: "Documentation", max_marks: 15 },
  { criterion: "Testing", max_marks: 10 },
  { criterion: "Presentation", max_marks: 10 },
];
const PHASES = [
  "Requirement Analysis", "Research", "Design",
  "Development", "Testing", "Documentation",
];
/** Mentor final evaluation criteria — same list as the backend constant.
 * Scored 1–10 each (total 70); overall remarks are free text, not scored.
 * This is a mentor workflow, not an official college rubric. */
export const FINAL_EVALUATION_CRITERIA = [
  "Problem Definition", "Innovation", "Technical Implementation",
  "Functionality", "Complexity", "Documentation", "Presentation",
];
export const FINAL_EVALUATION_TOTAL = 70;
/** Matches the backend's week-unlock formula: int(index * 14 / 6) + 1. */
const UNLOCK_WEEKS = PHASES.map((_, i) => Math.floor((i * 14) / 6) + 1);
const CURRENT_WEEK = 8;

const SKILL_POOL = [
  "Python", "Java", "React", "Node.js", "TensorFlow", "Flutter",
  "SQL", "JavaScript", "C++", "Machine Learning", "UI/UX", "Docker",
];
const INTEREST_POOL = [
  "computer vision", "web apps", "IoT", "chatbots",
  "data analytics", "cybersecurity", "mobile apps", "cloud computing",
];

const STUDENT_NAMES: [string, string][] = [
  ["Aarav", "Sharma"], ["Priya", "Nair"], ["Rohan", "Patel"], ["Sneha", "Kulkarni"],
  ["Aditya", "Verma"], ["Ishita", "Singh"], ["Kabir", "Mehta"], ["Ananya", "Desai"],
  ["Arjun", "Reddy"], ["Divya", "Iyer"], ["Vikram", "Joshi"], ["Riya", "Gupta"],
  ["Manav", "Shah"], ["Tara", "Menon"], ["Dev", "Kapoor"], ["Meera", "Nair"],
  ["Yash", "Thakur"], ["Kavya", "Rao"], ["Nikhil", "Bose"], ["Pooja", "Yadav"],
  ["Aryan", "Khan"], ["Sana", "Shaikh"], ["Farhan", "Ansari"], ["Neha", "Jain"],
  ["Rahul", "Deshpande"], ["Shreya", "Pillai"], ["Varun", "Shetty"], ["Anika", "Bhatt"],
  ["Karthik", "Murthy"], ["Lakshmi", "Prasad"], ["Om", "Chavan"], ["Ritu", "Malhotra"],
  ["Sahil", "Qureshi"], ["Tanvi", "Sawant"], ["Vihaan", "Agarwal"], ["Zoya", "Khan"],
  ["Arjun", "Nair"], ["Ira", "Choudhary"], ["Devika", "Rana"],
];

const MENTOR_DEFS: { name: string; department: string; email: string }[] = [
  { name: "Dr. Neha Kulkarni", department: "Computer Engineering", email: "mentor@demo.com" },
  { name: "Prof. Rohan Deshmukh", department: "Computer Engineering", email: "rohan.deshmukh@demo.com" },
  { name: "Prof. Sneha Patil", department: "Computer Engineering", email: "sneha.patil@demo.com" },
  { name: "Prof. Vikram Shah", department: "Computer Engineering", email: "vikram.shah@demo.com" },
  { name: "Prof. Ananya Iyer", department: "Computer Engineering", email: "ananya.iyer@demo.com" },
  { name: "Prof. Kunal Jadhav", department: "Computer Engineering", email: "kunal.jadhav@demo.com" },
];

interface GroupDef {
  name: string; batch: string; division: string; mentor: number; status: Group["status"];
  members: number[];
  /** Year of study for the whole group (FE/SE/TE/BE). Groups carry no year
   * column in the backend either — the year lives on students — so the
   * seed assigns one year per group and every member inherits it. This
   * gives the mentor multi-year supervision: Neha TE+SE, Rohan BE+TE,
   * Sneha TE+BE, Vikram BE+SE, Ananya TE only, Kunal BE only. */
  year: string;
}

const GROUP_DEFS: GroupDef[] = [
  { name: "Alpha Coders", batch: "B1", division: "A", mentor: 1, status: "active", members: [0, 1, 2, 3], year: "TE" },
  { name: "Byte Builders", batch: "B1", division: "A", mentor: 2, status: "active", members: [4, 5, 6, 7], year: "BE" },
  { name: "Tech Titans", batch: "B2", division: "A", mentor: 3, status: "active", members: [8, 9, 10, 11], year: "TE" },
  { name: "Innovators", batch: "B2", division: "B", mentor: 4, status: "active", members: [12, 13, 14, 15], year: "BE" },
  { name: "Code Crafters", batch: "B3", division: "B", mentor: 5, status: "active", members: [16, 17, 18, 19], year: "TE" },
  { name: "Pixel Pioneers", batch: "B3", division: "A", mentor: 6, status: "active", members: [20, 21, 22, 23], year: "BE" },
  { name: "Data Dynamos", batch: "B1", division: "B", mentor: 1, status: "active", members: [24, 25, 26, 27], year: "SE" },
  { name: "Cloud Chasers", batch: "B2", division: "A", mentor: 2, status: "active", members: [28, 29, 30, 31], year: "TE" },
  { name: "Robo Rangers", batch: "B3", division: "B", mentor: 3, status: "needs_review", members: [32, 33, 34], year: "BE" },
  { name: "NextGen", batch: "B1", division: "A", mentor: 4, status: "draft", members: [35, 36], year: "SE" },
];

const HISTORICAL: { title: string; description: string; domain: string; year: string }[] = [
  { title: "Smart Attendance System using Face Recognition", description: "Automated classroom attendance using facial recognition with a teacher dashboard, daily reports and proxy-detection alerts.", domain: "Artificial Intelligence & Machine Learning", year: "2023-2024" },
  { title: "Campus Event Management Portal", description: "A web portal for creating, registering and managing college events with role-based access for organizers, participants and admins.", domain: "Web Development", year: "2023-2024" },
  { title: "AI-Based Traffic Sign Recognition", description: "A convolutional neural network that classifies traffic signs from camera frames to assist driver-assistance prototypes.", domain: "Artificial Intelligence & Machine Learning", year: "2023-2024" },
  { title: "IoT Smart Irrigation System", description: "Soil-moisture sensors and a microcontroller that automate watering schedules, with a mobile dashboard for farmers.", domain: "Internet of Things & Embedded Systems", year: "2023-2024" },
  { title: "E-Learning Platform with Video Conferencing", description: "Course hosting, quizzes and live classes in one platform, built for remote classroom use during the semester.", domain: "Web Development", year: "2023-2024" },
  { title: "Expense Tracker Mobile App", description: "A Flutter app to record daily expenses, categorize spending and visualize monthly budgets with charts.", domain: "Mobile Application Development", year: "2023-2024" },
  { title: "Sentiment Analysis of Social Media Posts", description: "NLP pipeline that classifies public posts as positive, negative or neutral and tracks sentiment trends by topic.", domain: "Artificial Intelligence & Machine Learning", year: "2023-2024" },
  { title: "Hospital Management System", description: "Patient registration, appointment scheduling and billing for a small clinic, with doctor and receptionist roles.", domain: "Web Development", year: "2023-2024" },
  { title: "Online Examination Portal with Proctoring", description: "Timed online exams with tab-switch detection, randomized question sets and automated result generation.", domain: "Web Development", year: "2024-2025" },
  { title: "Smart Parking System using IoT", description: "Ultrasonic sensors report free parking slots in real time to a web dashboard for campus parking lots.", domain: "Internet of Things & Embedded Systems", year: "2024-2025" },
  { title: "Chatbot for College Enquiries", description: "A retrieval-based chatbot that answers admission, timetable and fee questions from the college handbook.", domain: "Artificial Intelligence & Machine Learning", year: "2024-2025" },
  { title: "Blockchain-Based Certificate Verification", description: "Academic certificates anchored on a blockchain so employers can verify authenticity without contacting the college.", domain: "Blockchain", year: "2024-2025" },
  { title: "Online Food Ordering System", description: "A campus canteen ordering app with live order tracking, wallet payments and daily menu management.", domain: "Web Development", year: "2024-2025" },
  { title: "Smart Traffic Management System", description: "Signal timing adjusted from live vehicle counts captured by roadside cameras, with a dashboard for traffic wardens.", domain: "Internet of Things & Embedded Systems", year: "2024-2025" },
  { title: "E-Voting System with Biometric Verification", description: "A college election platform with fingerprint-verified voter identity, encrypted ballots and instant result tallying.", domain: "Cybersecurity & Networks", year: "2024-2025" },
  { title: "Fitness Tracking and Diet Planning App", description: "Workout logging, step tracking and personalized diet plans generated from user goals and activity history.", domain: "Mobile Application Development", year: "2024-2025" },
  { title: "Library Chatbot for Student Queries", description: "A chatbot trained on library records that answers book availability, due-date and fine questions in natural language.", domain: "Artificial Intelligence & Machine Learning", year: "2024-2025" },
  { title: "Weather Forecasting Dashboard", description: "A dashboard that visualizes historical weather data and short-term forecasts with interactive charts and alerts.", domain: "Data Science & Analytics", year: "2024-2025" },
  { title: "Online Auction Platform", description: "Timed auctions with live bidding, seller ratings and secure payment escrow for second-hand campus goods.", domain: "Web Development", year: "2024-2025" },
  { title: "Smart Home Automation System", description: "A central hub controlling lights, fans and security sensors from a phone app, with energy-usage reports.", domain: "Internet of Things & Embedded Systems", year: "2024-2025" },
];

interface CurrentDef {
  group: number; title: string; description: string; domain: string;
  status: Project["status"]; feedback?: string | null;
  milestoneStates?: Milestone["status"][]; scores?: (number | null)[];
  problem_statement?: string; proposed_solution?: string;
  technologies?: string; expected_outcomes?: string;
}

const CURRENT: CurrentDef[] = [
  { group: 0, title: "AI-Powered Study Planner", description: "A planner that builds weekly study schedules from a student's syllabus, deadlines and past performance, with reminders and progress analytics.", domain: "Artificial Intelligence & Machine Learning", status: "approved",
    problem_statement: "Students juggle syllabi, deadlines and revision across subjects with no single plan, so study time goes to whatever feels urgent instead of what matters most.",
    proposed_solution: "A planner that builds a weekly schedule from the syllabus, upcoming deadlines and past performance, then adjusts it as tasks are completed or missed.",
    technologies: "React, FastAPI, PostgreSQL, scikit-learn",
    expected_outcomes: "A working planner with weekly schedules, reminders and progress analytics, evaluated with a small group of student testers.",
    milestoneStates: ["completed", "completed", "completed", "completed", "in_progress", "not_started"],
    scores: [17, 21, 16, 12, 8, 8] },
  { group: 1, title: "AI-Based Student Performance Prediction System", description: "A model that predicts end-semester performance from attendance, internal marks and assignment trends, with early-warning alerts for mentors.", domain: "Artificial Intelligence & Machine Learning", status: "approved",
    milestoneStates: ["completed", "completed", "completed", "completed", "completed", "completed"],
    scores: [16, 20, 15, 13, 9, 10] },
  { group: 2, title: "Gesture-Controlled Presentation Tool", description: "Navigate slides with hand gestures captured by a webcam, so presenters can move freely without a clicker.", domain: "Artificial Intelligence & Machine Learning", status: "approved",
    milestoneStates: ["completed", "not_started", "not_started", "in_progress", "not_started", "not_started"],
    scores: [16, null, null, null, null, null] },
  { group: 3, title: "Real-Time Collaborative Code Editor", description: "A shared editor with live cursors, syntax highlighting and in-browser code execution for pair programming practice.", domain: "Web Development", status: "approved",
    milestoneStates: ["completed", "completed", "completed", "completed", "completed", "in_progress"],
    scores: [18, 23, 18, 13, 9, 9] },
  { group: 4, title: "Crop Disease Detection App", description: "Farmers photograph a leaf and the app identifies likely crop diseases with treatment suggestions, working offline.", domain: "Artificial Intelligence & Machine Learning", status: "approved",
    milestoneStates: ["completed", "in_progress", "not_started", "not_started", "not_started", "not_started"],
    scores: [null, null, null, null, null, null] },
  { group: 5, title: "AR Campus Navigation", description: "An augmented-reality wayfinding app that overlays directions to classrooms and labs on the phone camera view.", domain: "Mobile Application Development", status: "pending" },
  { group: 6, title: "Voice-Activated Home Automation", description: "Control lights, fans and appliances with voice commands through a low-cost microcontroller hub.", domain: "Internet of Things & Embedded Systems", status: "pending",
    problem_statement: "Switching appliances still means walking to each switch, which is inconvenient for elderly and mobility-impaired users at home.",
    proposed_solution: "A low-cost microcontroller hub that listens for voice commands and switches lights, fans and appliances over local wireless, with no cloud dependency.",
    technologies: "ESP32, MQTT, React Native",
    expected_outcomes: "A working hub controlling at least three appliance types, with a measured command-recognition rate on a fixed test phrase set." },
  { group: 7, title: "Machine Learning-Based Fraud Detection System", description: "A classifier that flags suspicious card transactions in real time using transaction history, location and spending patterns.", domain: "Artificial Intelligence & Machine Learning", status: "under_review",
    problem_statement: "Card fraud is usually caught after the money is gone, because rule-based checks miss novel spending patterns.",
    proposed_solution: "A classifier that scores each transaction in real time from history, location and spending patterns, and flags the suspicious ones for review before settlement.",
    technologies: "Python, scikit-learn, FastAPI",
    expected_outcomes: "A trained classifier with a precision/recall report on held-out transactions, plus a demo dashboard showing flagged cases." },
  { group: 8, title: "Social Media Clone", description: "A generic social feed with posts, likes and comments.", domain: "Web Development", status: "declined",
    feedback: "Scope is too broad and overlaps existing platforms. Narrow it to one novel feature — for example, anonymous academic Q&A for your own college — and resubmit." },
  { group: 9, title: "Online Quiz App", description: "A quiz app with multiple-choice questions.", domain: "Web Development", status: "rejected",
    feedback: "Duplicate of an approved project from the previous batch with no differentiating feature." },
];

function fullName(i: number): string {
  const [f, l] = STUDENT_NAMES[i];
  return `${f} ${l}`;
}

function emailFor(i: number): string {
  const [f, l] = STUDENT_NAMES[i];
  return `${f.toLowerCase()}.${l.toLowerCase()}@demo.com`;
}

export function buildSeedState(): DemoState {
  const users: DemoUser[] = [];
  const students: StudentProfile[] = [];
  const teachers: Teacher[] = [];

  users.push({ id: 1, email: "admin@demo.com", full_name: "Aditi Rao", role: "admin", email_verified: true, is_active: true, password: "Demo@123" });
  users.push({ id: 2, email: "coordinator@demo.com", full_name: "Karan Mehta", role: "coordinator", email_verified: true, is_active: true, password: "Demo@123" });
  MENTOR_DEFS.forEach((m, i) => {
    users.push({ id: 3 + i, email: m.email, full_name: m.name, role: "teacher", email_verified: true, is_active: true, password: "Demo@123" });
    teachers.push({ id: i + 1, department: m.department, user: users[users.length - 1] });
  });
  users.push({ id: 10, email: "project.archive@demo.com", full_name: "Project Archive", role: "teacher", email_verified: true, is_active: false });
  teachers.push({ id: 7, department: "Archive", user: users[users.length - 1] });

  const groupOfStudent = new Map<number, GroupDef>();
  GROUP_DEFS.forEach((g) => g.members.forEach((s) => groupOfStudent.set(s, g)));

  STUDENT_NAMES.forEach((_, i) => {
    const group = groupOfStudent.get(i);
    const isDemoStudent = i === 0;
    const user: DemoUser = {
      id: 11 + i,
      email: isDemoStudent ? "student@demo.com" : emailFor(i),
      full_name: fullName(i),
      role: "student",
      email_verified: true,
      is_active: true,
      // Every seeded demo student can sign in with Demo@123, so the guide
      // demo can show leader and non-leader views (not just Aarav's).
      password: "Demo@123",
    };
    users.push(user);
    // Recommendation profiles: varied experience levels and domains, so
    // the same catalogue ranks differently per student. Student 37 (Ira,
    // ungrouped) is deliberately incomplete — no skills, interests,
    // domains or experience — to prove neutral-50 scoring still returns
    // results instead of erroring.
    const isIncomplete = i === 37;
    const skills = isIncomplete ? [] : [SKILL_POOL[i % SKILL_POOL.length], SKILL_POOL[(i + 3) % SKILL_POOL.length], SKILL_POOL[(i + 5) % SKILL_POOL.length]];
    const interests = isIncomplete ? [] : [INTEREST_POOL[i % INTEREST_POOL.length], INTEREST_POOL[(i + 2) % INTEREST_POOL.length]];
    const DOMAIN_POOL = ["Artificial Intelligence & Machine Learning", "Web Development", "Mobile Application Development", "Data Science & Analytics", "Cybersecurity & Networks"];
    students.push({
      id: i + 1,
      roll_number: `2023${String(101 + i)}`,
      branch: i % 4 === 3 ? "Information Technology" : "Computer Engineering",
      // Year of study comes from the student's group (ungrouped students
      // default to TE, matching their previous values).
      year: group ? group.year : "TE",
      division: group ? group.division : "A",
      batch: group ? group.batch : "B1",
      skills,
      interests,
      preferred_domains: isIncomplete ? [] : [DOMAIN_POOL[i % DOMAIN_POOL.length]],
      experience_level: isIncomplete ? null : (["Beginner", "Intermediate", "Advanced"] as const)[i % 3],
      preferred_technologies: isIncomplete ? [] : skills.slice(0, 2),
      github_url: i % 3 === 0 ? `https://github.com/${fullName(i).toLowerCase().replace(" ", "")}` : null,
      user,
    });
  });

  const groups: Group[] = GROUP_DEFS.map((g, gi) => ({
    id: gi + 1,
    name: g.name,
    academic_year: "2026-2027",
    semester: "Semester VI",
    division: g.division,
    batch: g.batch,
    mentor_id: g.mentor,
    mentor_name: MENTOR_DEFS[g.mentor - 1].name,
    status: g.status,
    exception_approved: false,
    exception_reason: null,
    created_at: NOW,
    // Members carry their student details so group/project year filters
    // and the group detail need no extra lookups. (Groups carry no year
    // column — the year is derived from these member rows.)
    members: g.members.map((s, mi) => ({
      student_id: s + 1,
      is_leader: mi === 0,
      student_name: fullName(s),
      student_year: students[s].year,
      roll_number: students[s].roll_number,
      branch: students[s].branch,
      division: students[s].division,
    })),
  }));

  const projects: Project[] = [];
  HISTORICAL.forEach((h, i) => {
    projects.push({
      id: i + 1, title: h.title, description: h.description, domain: h.domain,
      status: "approved", feedback: null, similarity_score: 0,
      group_id: null,
      teacher_id: 7, teacher_name: "Project Archive", team_name: null,
      academic_year: h.year, semester: i % 2 === 0 ? "Semester V" : "Semester VI",
      division: null, batch: null,
      source: "historical_workbook", is_historical: true,
      created_at: NOW, reviewed_at: NOW, members: [],
    });
  });

  const milestones: Record<number, Milestone[]> = {};
  const evaluations: Record<number, Evaluation[]> = {};
  const uploads: Record<number, Upload[]> = {};

  CURRENT.forEach((c, ci) => {
    // Current proposals follow the historical archive, so ids never collide
    // with it (historical ids are 1..HISTORICAL.length).
    const id = HISTORICAL.length + 1 + ci;
    const g = GROUP_DEFS[c.group];
    const members = g.members.map((s, mi) => ({
      student_id: s + 1, is_leader: mi === 0, student_name: fullName(s),
      student_year: students[s].year, roll_number: students[s].roll_number,
      branch: students[s].branch, division: students[s].division,
    }));
    projects.push({
      id, title: c.title, description: c.description, domain: c.domain,
      problem_statement: c.problem_statement ?? null,
      proposed_solution: c.proposed_solution ?? null,
      technologies: c.technologies ?? null,
      expected_outcomes: c.expected_outcomes ?? null,
      status: c.status, feedback: c.feedback ?? null, similarity_score: 0,
      group_id: c.group + 1,
      teacher_id: g.mentor, teacher_name: MENTOR_DEFS[g.mentor - 1].name,
      team_name: g.name, academic_year: "2026-2027", semester: "Semester VI",
      division: g.division, batch: g.batch,
      source: "proposal", is_historical: false,
      created_at: NOW, reviewed_at: c.status === "pending" ? null : NOW,
      members,
    });

    if (c.status === "approved" && c.milestoneStates) {
      milestones[id] = PHASES.map((phase, pi) => ({
        id: id * 100 + pi, project_id: id, phase, order_index: pi,
        status: c.milestoneStates![pi],
        notes: c.milestoneStates![pi] === "completed" ? `${phase} finished and reviewed.` : c.milestoneStates![pi] === "in_progress" ? `Work on ${phase} is underway.` : null,
        updated_at: NOW, unlocks_at_week: UNLOCK_WEEKS[pi], current_week: CURRENT_WEEK,
      }));
      evaluations[id] = RUBRIC.map((r, ri) => {
        const teacherScore = c.scores ? c.scores[ri] : null;
        const progressRatio = c.milestoneStates!.filter((s) => s === "completed").length / PHASES.length;
        const ai = ["Documentation", "Testing", "Code Quality", "Functionality"].includes(r.criterion)
          ? Math.round(r.max_marks * progressRatio * 10) / 10
          : null;
        return {
          id: id * 100 + ri, project_id: id, criterion: r.criterion, max_marks: r.max_marks,
          ai_suggested_score: ai, teacher_score: teacherScore ?? null,
          comments: teacherScore !== null && teacherScore !== undefined ? "Reviewed by mentor." : null,
        };
      });
    }
  });

  uploads[21] = [
    {
      id: 2101, project_id: 21, version_number: 1, uploaded_by_id: 1, uploaded_by_name: "Aarav Sharma",
      original_filename: "study-planner-v1.zip", file_count: 12, total_size_bytes: 48210,
      file_manifest: [{ name: "README.md", size: 1200, hash: "demo-a1" }, { name: "src/app.py", size: 8400, hash: "demo-a2" }],
      notes: "Initial scaffold: login page and dashboard layout.",
      files_added: ["README.md", "src/app.py"], files_modified: [], files_removed: [],
      ai_progress_summary: "Initial upload with 12 files — project scaffold in place.",
      ai_progress_source: "heuristic", ai_activity_level: "high", uploaded_at: "2026-10-20T10:00:00",
    },
    {
      id: 2102, project_id: 21, version_number: 2, uploaded_by_id: 1, uploaded_by_name: "Aarav Sharma",
      original_filename: "study-planner-v2.zip", file_count: 15, total_size_bytes: 61440,
      file_manifest: [{ name: "README.md", size: 1300, hash: "demo-b1" }, { name: "src/app.py", size: 9200, hash: "demo-b2" }, { name: "src/planner.py", size: 7600, hash: "demo-b3" }],
      notes: "Added the scheduling algorithm and weekly view.",
      files_added: ["src/planner.py"], files_modified: ["README.md", "src/app.py"], files_removed: [],
      ai_progress_summary: "Solid increment: scheduling algorithm added plus updates to the existing app shell.",
      ai_progress_source: "heuristic", ai_activity_level: "high", uploaded_at: "2026-10-27T10:00:00",
    },
  ];
  uploads[22] = [
    {
      id: 2201, project_id: 22, version_number: 1, uploaded_by_id: 5, uploaded_by_name: "Aditya Verma",
      original_filename: "performance-prediction-v1.zip", file_count: 18, total_size_bytes: 76400,
      file_manifest: [{ name: "src/model.py", size: 11200, hash: "demo-d1" }, { name: "data/sample.csv", size: 5400, hash: "demo-d2" }],
      notes: "Baseline model trained on internal marks and attendance data.",
      files_added: ["src/model.py", "data/sample.csv"], files_modified: [], files_removed: [],
      ai_progress_summary: "Initial upload with 18 files — baseline model in place.",
      ai_progress_source: "heuristic", ai_activity_level: "high", uploaded_at: "2026-10-21T10:00:00",
    },
    {
      id: 2202, project_id: 22, version_number: 2, uploaded_by_id: 5, uploaded_by_name: "Aditya Verma",
      original_filename: "performance-prediction-v2.zip", file_count: 22, total_size_bytes: 91800,
      file_manifest: [{ name: "src/model.py", size: 12400, hash: "demo-e1" }, { name: "src/dashboard.py", size: 9800, hash: "demo-e2" }],
      notes: "Added mentor alert dashboard and early-warning thresholds.",
      files_added: ["src/dashboard.py"], files_modified: ["src/model.py"], files_removed: [],
      ai_progress_summary: "Dashboard and alerting added on top of the baseline model.",
      ai_progress_source: "heuristic", ai_activity_level: "high", uploaded_at: "2026-10-28T10:00:00",
    },
  ];
  uploads[25] = [
    {
      id: 2501, project_id: 25, version_number: 1, uploaded_by_id: 17, uploaded_by_name: "Yash Thakur",
      original_filename: "crop-disease-app-v1.zip", file_count: 16, total_size_bytes: 120400,
      file_manifest: [{ name: "app/main.dart", size: 9800, hash: "demo-f1" }, { name: "assets/model.tflite", size: 84200, hash: "demo-f2" }],
      notes: "First working build: photo capture plus offline inference.",
      files_added: ["app/main.dart", "assets/model.tflite"], files_modified: [], files_removed: [],
      ai_progress_summary: "Initial upload with 16 files — offline inference working.",
      ai_progress_source: "heuristic", ai_activity_level: "medium", uploaded_at: "2026-10-25T10:00:00",
    },
  ];
  uploads[24] = [
    {
      id: 2401, project_id: 24, version_number: 1, uploaded_by_id: 13, uploaded_by_name: "Manav Shah",
      original_filename: "code-editor-v1.zip", file_count: 21, total_size_bytes: 90200,
      file_manifest: [{ name: "src/editor.js", size: 15000, hash: "demo-c1" }],
      notes: "First working editor with live cursors.",
      files_added: ["src/editor.js"], files_modified: [], files_removed: [],
      ai_progress_summary: "Initial upload with 21 files — core editor working.",
      ai_progress_source: "heuristic", ai_activity_level: "high", uploaded_at: "2026-10-24T10:00:00",
    },
  ];

  const roster: RosterEntry[] = [
    ...students.map((s) => ({
      id: s.id, email: s.user.email, full_name: s.user.full_name, role: "student",
      year: s.year, branch: s.branch, division: s.division, batch: s.batch,
      imported_from: "demo-roster.csv", created_at: NOW,
    })),
    ...teachers.filter((t) => t.id <= 6).map((t) => ({
      id: 100 + t.id, email: t.user.email, full_name: t.user.full_name, role: "teacher",
      year: null, branch: t.department, division: null, batch: null,
      imported_from: "demo-roster.csv", created_at: NOW,
    })),
  ];

  const announcements: Announcement[] = [
    { id: 1, title: "Welcome to the new semester", body: "Mini-project proposals open this week. Students: pick your own topic, choose your mentor, and form your team of up to four.", audience: "all", audience_value: null, created_by_id: 2, is_active: true, created_at: NOW },
    { id: 2, title: "TE viva schedule published", body: "TE mini-project vivas begin next month. Check your milestone progress and prepare your demo early.", audience: "year", audience_value: "TE", created_by_id: 2, is_active: true, created_at: NOW },
    { id: 3, title: "Batch B1 lab session moved", body: "This week's B1 lab session moves to Thursday, 2 PM, Lab 3. Bring your project laptops.", audience: "batch", audience_value: "B1", created_by_id: 2, is_active: true, created_at: NOW },
    { id: 4, title: "Alpha Coders: mentor meeting", body: "Group Alpha Coders meets Dr. Neha Kulkarni on Friday to review the study planner prototype.", audience: "group", audience_value: "1", created_by_id: 2, is_active: true, created_at: NOW },
    { id: 5, title: "Proposal submission deadline", body: "All pending proposals must be submitted by Friday. Declined proposals can be edited and resubmitted.", audience: "all", audience_value: null, created_by_id: 2, is_active: true, created_at: NOW },
    { id: 6, title: "Mentor review schedule", body: "Mentors review pending proposals this week. Groups with Under Review proposals should be ready to answer questions in their mentor meetings.", audience: "all", audience_value: null, created_by_id: 2, is_active: true, created_at: NOW },
    { id: 7, title: "Project progress review — Week 10", body: "The Week 10 progress review covers Requirement Analysis through Development. Bring your milestone evidence and latest build.", audience: "all", audience_value: null, created_by_id: 2, is_active: true, created_at: NOW },
    { id: 8, title: "Final documentation submission", body: "Final documentation (report, diagrams and user manual) is due in Week 13. Upload the final version through the Document Uploads page.", audience: "all", audience_value: null, created_by_id: 2, is_active: true, created_at: NOW },
    { id: 9, title: "Department project presentation", body: "Shortlisted projects present to the department panel in the seminar hall. Presentation slots and the evaluation sheet will be shared next week.", audience: "all", audience_value: null, created_by_id: 2, is_active: true, created_at: NOW },
    { id: 10, title: "Mid-semester progress reports due", body: "Mentors: submit mid-semester progress remarks for your assigned groups by the end of this week.", audience: "all", audience_value: null, created_by_id: 2, is_active: true, created_at: NOW },
  ];

  // Demo student Aarav Sharma is user id 11 (admin 1, coordinator 2, mentors 3-8, archive 10).
  const notifications: DemoNotification[] = [
    { id: 1, user_id: 11, title: "Project 'AI-Powered Study Planner' approved", body: "Your mentor approved the proposal. Milestones and the evaluation rubric are now active.", kind: "review", related_project_id: 21, is_read: false, created_at: NOW },
    { id: 2, user_id: 11, title: "Group 'Alpha Coders' is now active", body: "Your group has been published by the coordinator.", kind: "group", related_project_id: null, is_read: false, created_at: NOW },
    { id: 3, user_id: 11, title: "Milestone feedback", body: "Your mentor left feedback on the Design milestone.", kind: "project", related_project_id: 21, is_read: true, created_at: NOW },
    { id: 4, user_id: 8, title: "New proposal awaiting review", body: "AR Campus Navigation was submitted by Pixel Pioneers.", kind: "review", related_project_id: 26, is_read: false, created_at: NOW },
    { id: 5, user_id: 5, title: "Proposal resubmitted", body: "Social Media Clone was edited and resubmitted for review.", kind: "review", related_project_id: 29, is_read: true, created_at: NOW },
    { id: 6, user_id: 2, title: "Group 'Robo Rangers' needs review", body: "An incomplete group (3 of 4 members) is waiting for exception approval.", kind: "group", related_project_id: null, is_read: false, created_at: NOW },
    { id: 7, user_id: 2, title: "New student registered", body: "Ira Choudhary created an account and joined the roster.", kind: "general", related_project_id: null, is_read: true, created_at: NOW },
    { id: 8, user_id: 1, title: "New coordinator account created", body: "Karan Mehta was added as a project coordinator.", kind: "general", related_project_id: null, is_read: false, created_at: NOW },
    { id: 9, user_id: 3, title: "New document uploaded", body: "Version 2 of 'AI-Powered Study Planner' was uploaded by Alpha Coders.", kind: "upload", related_project_id: 21, is_read: false, created_at: NOW },
    { id: 10, user_id: 6, title: "New document uploaded", body: "Version 1 of 'Real-Time Collaborative Code Editor' was uploaded by Innovators.", kind: "upload", related_project_id: 24, is_read: false, created_at: NOW },
    { id: 11, user_id: 4, title: "Milestone updated", body: "The Design milestone of 'AI-Based Student Performance Prediction System' was marked completed.", kind: "project", related_project_id: 30, is_read: false, created_at: NOW },
    { id: 12, user_id: 7, title: "New document uploaded", body: "Version 1 of 'Crop Disease Detection App' was uploaded by Code Crafters.", kind: "upload", related_project_id: 25, is_read: false, created_at: NOW },
    { id: 13, user_id: 2, title: "Proposal approved", body: "'AI-Based Student Performance Prediction System' (Byte Builders) was approved by its mentor.", kind: "review", related_project_id: 30, is_read: false, created_at: NOW },
    { id: 14, user_id: 46, title: "Proposal rejected", body: "Your group's proposal 'Online Quiz App' was rejected: duplicate of an approved project from the previous batch with no differentiating feature.", kind: "review", related_project_id: 30, is_read: false, created_at: NOW },
  ];

  // Preserved review history for the decided proposals (the live backend
  // appends a row on every review; the seed mirrors the decisions that
  // produced the current statuses). Reviewer ids are user ids: Neha 3,
  // Sneha 5, Vikram 6.
  const proposalReviews: ProposalReview[] = [
    { id: 1, project_id: 21, reviewer_id: 3, reviewer_name: "Dr. Neha Kulkarni", status: "approved", feedback: null, created_at: NOW },
    { id: 2, project_id: 29, reviewer_id: 5, reviewer_name: "Prof. Sneha Patil", status: "declined",
      feedback: "Scope is too broad and overlaps existing platforms. Narrow it to one novel feature — for example, anonymous academic Q&A for your own college — and resubmit.", created_at: NOW },
    { id: 3, project_id: 30, reviewer_id: 6, reviewer_name: "Prof. Vikram Shah", status: "rejected",
      feedback: "Duplicate of an approved project from the previous batch with no differentiating feature.", created_at: NOW },
  ];

  // Mentor final evaluations: one submitted (project 22, all milestones
  // complete, mentor Rohan) and one draft (project 21, partially scored,
  // mentor Neha). Totals are computed here so the seed is self-consistent;
  // the router recomputes them on every read anyway.
  const buildFinalEval = (
    id: number, project_id: number, teacher_id: number, status: "draft" | "submitted",
    scores: { criterion: string; score: number | null }[],
    overall_remarks: string | null, submitted_at: string | null,
  ): FinalEvaluation => {
    const total = scores.reduce((s, x) => s + (x.score || 0), 0);
    return {
      id, project_id, teacher_id, status, overall_remarks, submitted_at,
      created_at: NOW, updated_at: NOW, scores, total,
      percent: Math.round((100 * total) / FINAL_EVALUATION_TOTAL * 10) / 10,
      total_max: FINAL_EVALUATION_TOTAL,
    };
  };
  const finalEvaluations: FinalEvaluation[] = [
    buildFinalEval(1, 22, 2, "submitted", [
      { criterion: "Problem Definition", score: 8 },
      { criterion: "Innovation", score: 7 },
      { criterion: "Technical Implementation", score: 8 },
      { criterion: "Functionality", score: 9 },
      { criterion: "Complexity", score: 7 },
      { criterion: "Documentation", score: 8 },
      { criterion: "Presentation", score: 9 },
    ], "Strong end-to-end implementation with a working mentor alert dashboard. Documentation could show more test evidence.", NOW),
    buildFinalEval(2, 21, 1, "draft", [
      { criterion: "Problem Definition", score: 8 },
      { criterion: "Innovation", score: 7 },
    ], "Draft: scored the early criteria; documentation and presentation pending the final demo.", null),
  ];

  return {
    version: 1,
    users, students, teachers, projects, groups, roster, announcements, notifications,
    milestones, evaluations, uploads, proposalReviews, finalEvaluations,
    recommendationIdeas: RECOMMENDATION_IDEAS.map((i) => ({ ...i })),
    nextId: 10000,
  };
}
