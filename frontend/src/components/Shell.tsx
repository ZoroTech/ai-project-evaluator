import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { get, put, type Notification } from "../lib/api";
import { homeForRole, useAuth } from "../lib/auth";
import ThemeToggle from "./ThemeToggle";

interface NavItem { to: string; label: string }
interface NavGroup { label: string; items: NavItem[] }

const NAV: Record<string, NavGroup[]> = {
  student: [
    // Group info lives on the Dashboard (the coordinator owns groups, so
    // there is no student group-management page). Projects is the
    // past-year archive only; AI recommendations and comparison live
    // inside Proposal Submission, not as separate destinations.
    { label: "Overview", items: [
      { to: "/student", label: "Dashboard" },
      { to: "/student/profile", label: "Profile & Skills" },
    ]},
    { label: "Projects", items: [
      { to: "/student/projects", label: "Past-Year Projects" },
      { to: "/student/recommendations", label: "Project Recommendations" },
    ]},
    { label: "My Work", items: [
      { to: "/student/proposal", label: "Proposal Submission" },
      { to: "/student/milestones", label: "Milestones & Tasks" },
      { to: "/student/uploads", label: "Document Uploads" },
    ]},
  ],
  // Mentor sidebar is exactly these 7 sections (redesign). Feedback is
  // not a separate destination: it lives on the proposal detail and the
  // group detail, where the decision it belongs to is made.
  teacher: [
    { label: "Overview", items: [
      { to: "/mentor", label: "Dashboard" },
      { to: "/mentor/groups", label: "Assigned Groups" },
    ]},
    { label: "Review", items: [
      { to: "/mentor/proposals", label: "Project Proposals" },
      { to: "/mentor/milestones", label: "Milestones & Tasks" },
      { to: "/mentor/documents", label: "Documents" },
      { to: "/mentor/evaluations", label: "Final Evaluation" },
      { to: "/mentor/notifications", label: "Notifications" },
    ]},
  ],
  coordinator: [
    { label: "Overview", items: [
      { to: "/coordinator", label: "Dashboard" },
      { to: "/coordinator/roster", label: "Student Roster" },
    ]},
    { label: "Groups", items: [
      { to: "/coordinator/generate", label: "Group Generation" },
      { to: "/coordinator/groups", label: "Group Management" },
      { to: "/coordinator/progress", label: "Progress Monitoring" },
    ]},
    { label: "Mentors", items: [
      { to: "/coordinator/mentors", label: "Mentor Assignment" },
      { to: "/coordinator/workload", label: "Mentor Workload" },
    ]},
    { label: "Oversight", items: [
      { to: "/coordinator/proposals", label: "Proposal Oversight" },
      { to: "/coordinator/reports", label: "Reports" },
      { to: "/coordinator/recommendations", label: "Recommendation Catalogue" },
    ]},
    { label: "Broadcast", items: [
      { to: "/coordinator/announcements", label: "Announcements" },
    ]},
  ],
  admin: [
    { label: "Overview", items: [
      { to: "/admin", label: "Dashboard" },
      { to: "/admin/analytics", label: "Analytics" },
    ]},
    { label: "People", items: [
      { to: "/admin/import", label: "Bulk Student Import" },
      { to: "/admin/students", label: "Student Directory" },
      { to: "/admin/faculty", label: "Faculty Management" },
      { to: "/admin/coordinators", label: "Coordinator" },
    ]},
    { label: "Content", items: [
      { to: "/admin/structure", label: "Academic Structure" },
      { to: "/admin/historical", label: "Historical Projects" },
      { to: "/admin/recommendations", label: "Recommendation Catalogue" },
    ]},
    { label: "System", items: [
      { to: "/admin/settings", label: "System Settings" },
    ]},
  ],
};

const ROLE_LABEL: Record<string, string> = {
  student: "Student", teacher: "Mentor", coordinator: "Project Coordinator", admin: "Admin",
};

function NavContent({ role, onNavigate }: { role: string; onNavigate?: () => void }) {
  const groups = NAV[role] || NAV.student;
  return (
    <nav className="flex flex-col gap-6 px-3 py-5">
      {groups.map((g) => (
        <div key={g.label}>
          <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-widest text-slate-500">
            {g.label}
          </p>
          <div className="flex flex-col gap-0.5">
            {g.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/student" || item.to === "/mentor" || item.to === "/coordinator" || item.to === "/admin"}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `rounded-lg px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? "bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}

export default function Shell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [drawer, setDrawer] = useState(false);
  const [notes, setNotes] = useState<Notification[]>([]);
  const [showNotes, setShowNotes] = useState(false);

  useEffect(() => {
    if (!user) return;
    get<Notification[]>("/notifications/mine?limit=20")
      .then(setNotes)
      .catch(() => setNotes([]));
  }, [user]);

  const unread = notes.filter((n) => !n.is_read).length;

  const markRead = async (id: number) => {
    try {
      await put(`/notifications/${id}/read`);
      setNotes((n) => n.map((x) => (x.id === id ? { ...x, is_read: true } : x)));
    } catch { /* non-critical */ }
  };

  if (!user) return null;
  const role = user.role;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur-md">
        <div className="flex h-14 items-center gap-3 px-4">
          <button
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm lg:hidden"
            onClick={() => setDrawer(true)}
            aria-label="Open navigation"
          >
            ☰
          </button>
          <Link to={homeForRole(role)} className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 font-display text-sm font-bold text-white shadow-md">
              A
            </span>
            <span className="hidden font-display text-base font-semibold tracking-tight text-slate-900 sm:block">
              AI Project Evaluator
            </span>
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <div className="relative">
              <button
                className="relative rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100"
                onClick={() => setShowNotes((s) => !s)}
              >
                Notifications
                {unread > 0 && (
                  <span className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white">
                    {unread}
                  </span>
                )}
              </button>
              {showNotes && (
                <div className="glass-deep absolute right-0 top-11 w-80 max-w-[90vw] rounded-xl p-2 shadow-2xl">
                  {notes.length === 0 && (
                    <p className="px-3 py-4 text-sm text-slate-500">No notifications yet.</p>
                  )}
                  {notes.slice(0, 10).map((n) => (
                    <button
                      key={n.id}
                      onClick={() => markRead(n.id)}
                      className="block w-full rounded-lg px-3 py-2 text-left hover:bg-slate-100"
                    >
                      <p className={`text-sm ${n.is_read ? "text-slate-500" : "text-slate-900"}`}>{n.title}</p>
                      {n.body && <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{n.body}</p>}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <span className="hidden rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600 md:block">
              {ROLE_LABEL[role] || role}
            </span>
            <button
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100"
              onClick={() => { logout(); navigate("/login"); }}
            >
              Log out
            </button>
          </div>
        </div>
      </header>

      <div className="relative flex">
        <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-64 shrink-0 overflow-y-auto border-r border-slate-200 bg-white lg:block">
          <NavContent role={role} />
          <div className="px-6 pb-6">
            <p className="text-xs text-slate-500">
              Signed in as <span className="text-slate-600">{user.full_name}</span>
            </p>
          </div>
        </aside>

        {drawer && (
          <div className="fixed inset-0 z-50 bg-black/70 lg:hidden" onClick={() => setDrawer(false)}>
            <div
              className="glass-deep h-full w-72 overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-5 py-4">
                <span className="font-display font-semibold text-slate-900">AI Project Evaluator</span>
                <button onClick={() => setDrawer(false)} className="rounded-lg border border-slate-200 px-2.5 py-1 text-sm">✕</button>
              </div>
              <NavContent role={role} onNavigate={() => setDrawer(false)} />
            </div>
          </div>
        )}

        <main className="min-w-0 flex-1">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export function ShellPlaceholder({ children }: { children: ReactNode }) {
  return <div>{children}</div>;
}
