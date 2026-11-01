import { Navigate, Route, Routes } from "react-router-dom";
import Shell from "./components/Shell";
import { AuthProvider, homeForRole, useAuth } from "./lib/auth";
import { ToastProvider } from "./components/ui";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
// No Register page: student self-registration is disabled. Student
// accounts are created by the admin; password reset still exists.
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import Gallery from "./pages/Gallery";

import StudentDashboard from "./pages/student/Dashboard";
import StudentProfile from "./pages/student/Profile";
import StudentRecommendations from "./pages/student/Recommendations";
import RecommendationCatalogue from "./pages/shared/RecommendationCatalogue";
import StudentProjects from "./pages/student/Projects";
import Proposal from "./pages/student/Proposal";
import Milestones from "./pages/student/Milestones";
import Uploads from "./pages/student/Uploads";

import MentorDashboard from "./pages/mentor/Dashboard";
import MentorGroups from "./pages/mentor/Groups";
import MentorProposals from "./pages/mentor/Proposals";
import MentorMilestones from "./pages/mentor/Milestones";
import MentorEvaluations from "./pages/mentor/Evaluations";
import MentorNotifications from "./pages/mentor/Notifications";
import MentorDocuments from "./pages/mentor/Documents";

import CoordinatorDashboard from "./pages/coordinator/Dashboard";
import Roster from "./pages/coordinator/Roster";
import Generate from "./pages/coordinator/Generate";
import CoordinatorGroups from "./pages/coordinator/Groups";
import CoordinatorMentors from "./pages/coordinator/Mentors";
import Workload from "./pages/coordinator/Workload";
import Progress from "./pages/coordinator/Progress";
import CoordinatorProposals from "./pages/coordinator/Proposals";
import Reports from "./pages/coordinator/Reports";
import CoordinatorAnnouncements from "./pages/coordinator/Announcements";

import AdminDashboard from "./pages/admin/Dashboard";
import BulkImport from "./pages/admin/Import";
import AdminStudents from "./pages/admin/Students";
import Faculty from "./pages/admin/Faculty";
import Coordinators from "./pages/admin/Coordinators";
import Structure from "./pages/admin/Structure";
import Historical from "./pages/admin/Historical";
import Analytics from "./pages/admin/Analytics";
import Settings from "./pages/admin/Settings";

function RequireRole({ roles, children }: { roles: string[]; children: React.ReactNode }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (!roles.includes(user.role)) return <Navigate to={homeForRole(user.role)} replace />;
  return <>{children}</>;
}

function RoleHome() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={homeForRole(user.role)} replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/gallery" element={<Gallery />} />

          <Route element={<Shell />}>
            <Route path="/home" element={<RoleHome />} />
            <Route path="/student" element={<RequireRole roles={["student"]}><StudentDashboard /></RequireRole>} />
            <Route path="/student/profile" element={<RequireRole roles={["student"]}><StudentProfile /></RequireRole>} />
            <Route path="/student/recommendations" element={<RequireRole roles={["student"]}><StudentRecommendations /></RequireRole>} />
            <Route path="/student/projects" element={<RequireRole roles={["student"]}><StudentProjects /></RequireRole>} />
            <Route path="/student/proposal" element={<RequireRole roles={["student"]}><Proposal /></RequireRole>} />
            <Route path="/student/milestones" element={<RequireRole roles={["student"]}><Milestones /></RequireRole>} />
            <Route path="/student/uploads" element={<RequireRole roles={["student"]}><Uploads /></RequireRole>} />

            <Route path="/mentor" element={<RequireRole roles={["teacher"]}><MentorDashboard /></RequireRole>} />
            <Route path="/mentor/groups" element={<RequireRole roles={["teacher"]}><MentorGroups /></RequireRole>} />
            <Route path="/mentor/proposals" element={<RequireRole roles={["teacher"]}><MentorProposals /></RequireRole>} />
            <Route path="/mentor/milestones" element={<RequireRole roles={["teacher"]}><MentorMilestones /></RequireRole>} />
            <Route path="/mentor/evaluations" element={<RequireRole roles={["teacher"]}><MentorEvaluations /></RequireRole>} />
            <Route path="/mentor/notifications" element={<RequireRole roles={["teacher"]}><MentorNotifications /></RequireRole>} />
            <Route path="/mentor/documents" element={<RequireRole roles={["teacher"]}><MentorDocuments /></RequireRole>} />

            <Route path="/coordinator" element={<RequireRole roles={["coordinator", "admin"]}><CoordinatorDashboard /></RequireRole>} />
            <Route path="/coordinator/roster" element={<RequireRole roles={["coordinator", "admin"]}><Roster /></RequireRole>} />
            <Route path="/coordinator/generate" element={<RequireRole roles={["coordinator", "admin"]}><Generate /></RequireRole>} />
            <Route path="/coordinator/groups" element={<RequireRole roles={["coordinator", "admin"]}><CoordinatorGroups /></RequireRole>} />
            <Route path="/coordinator/mentors" element={<RequireRole roles={["coordinator", "admin"]}><CoordinatorMentors /></RequireRole>} />
            <Route path="/coordinator/workload" element={<RequireRole roles={["coordinator", "admin"]}><Workload /></RequireRole>} />
            <Route path="/coordinator/progress" element={<RequireRole roles={["coordinator", "admin"]}><Progress /></RequireRole>} />
            <Route path="/coordinator/proposals" element={<RequireRole roles={["coordinator", "admin"]}><CoordinatorProposals /></RequireRole>} />
            <Route path="/coordinator/reports" element={<RequireRole roles={["coordinator", "admin"]}><Reports /></RequireRole>} />
            <Route path="/coordinator/announcements" element={<RequireRole roles={["coordinator"]}><CoordinatorAnnouncements /></RequireRole>} />
            <Route path="/coordinator/recommendations" element={<RequireRole roles={["coordinator", "admin"]}><RecommendationCatalogue /></RequireRole>} />

            <Route path="/admin" element={<RequireRole roles={["admin"]}><AdminDashboard /></RequireRole>} />
            <Route path="/admin/import" element={<RequireRole roles={["admin"]}><BulkImport /></RequireRole>} />
            <Route path="/admin/students" element={<RequireRole roles={["admin"]}><AdminStudents /></RequireRole>} />
            <Route path="/admin/faculty" element={<RequireRole roles={["admin"]}><Faculty /></RequireRole>} />
            <Route path="/admin/coordinators" element={<RequireRole roles={["admin"]}><Coordinators /></RequireRole>} />
            <Route path="/admin/structure" element={<RequireRole roles={["admin"]}><Structure /></RequireRole>} />
            <Route path="/admin/historical" element={<RequireRole roles={["admin"]}><Historical /></RequireRole>} />
            <Route path="/admin/analytics" element={<RequireRole roles={["admin"]}><Analytics /></RequireRole>} />
            <Route path="/admin/settings" element={<RequireRole roles={["admin"]}><Settings /></RequireRole>} />
            <Route path="/admin/recommendations" element={<RequireRole roles={["admin"]}><RecommendationCatalogue /></RequireRole>} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ToastProvider>
    </AuthProvider>
  );
}
