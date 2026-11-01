import datetime
import enum

from sqlalchemy import (
    Boolean, Column, DateTime, Enum, Float, ForeignKey, Integer, JSON,
    String, Text, UniqueConstraint,
)
from sqlalchemy.orm import relationship

from pgvector.sqlalchemy import Vector

from .core.config import EMBEDDING_DIM
from .core.database import Base


class UserRole(str, enum.Enum):
    student = "student"
    teacher = "teacher"
    admin = "admin"
    coordinator = "coordinator"


class ProjectStatus(str, enum.Enum):
    pending = "pending"
    # Mentor has opened the proposal and is reviewing it.
    under_review = "under_review"
    approved = "approved"
    declined = "declined"
    rejected = "rejected"
    # Closed because another proposal from the same group was approved.
    # Only one proposal per group can ever be approved.
    not_selected = "not_selected"


class MilestoneStatus(str, enum.Enum):
    not_started = "not_started"
    in_progress = "in_progress"
    completed = "completed"


class GroupStatus(str, enum.Enum):
    draft = "draft"
    needs_review = "needs_review"
    active = "active"
    archived = "archived"


class SponsoredStatus(str, enum.Enum):
    draft = "draft"
    published = "published"
    closed = "closed"
    archived = "archived"


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    hashed_password = Column(String, nullable=True)
    full_name = Column(String, nullable=False)
    role = Column(Enum(UserRole), nullable=False)
    auth_provider = Column(String, nullable=False, default="password")
    email_verified = Column(Boolean, nullable=False, default=False)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    student_profile = relationship("StudentProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")
    teacher_profile = relationship("TeacherProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")


class StudentProfile(Base):
    __tablename__ = "student_profiles"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), unique=True, nullable=False)
    roll_number = Column(String, nullable=True)
    branch = Column(String, nullable=True)
    year = Column(String, nullable=True)
    division = Column(String, nullable=True)
    batch = Column(String, nullable=True)
    skills = Column(JSON, default=list)
    interests = Column(JSON, default=list)
    github_url = Column(String, nullable=True)
    # Recommendation engine (migration 0004). Year stays the registered
    # academic year and is never edited by the student themselves.
    preferred_domains = Column(JSON, default=list)
    experience_level = Column(String, nullable=True)
    preferred_technologies = Column(JSON, default=list)

    user = relationship("User", back_populates="student_profile")
    memberships = relationship("ProjectMember", back_populates="student", cascade="all, delete-orphan")
    group_memberships = relationship("GroupMember", back_populates="student", cascade="all, delete-orphan")


class TeacherProfile(Base):
    __tablename__ = "teacher_profiles"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), unique=True, nullable=False)
    department = Column(String, nullable=True)

    user = relationship("User", back_populates="teacher_profile")
    projects = relationship("Project", back_populates="teacher")
    mentored_groups = relationship("Group", back_populates="mentor")


class Project(Base):
    __tablename__ = "projects"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String, nullable=False)
    description = Column(Text, nullable=False)
    # Optional proposal detail fields (mentor redesign, migration 0003).
    # These are free-text context the student may supply at submission;
    # they are never used to auto-reject — similarity stays advisory.
    problem_statement = Column(Text, nullable=True)
    proposed_solution = Column(Text, nullable=True)
    technologies = Column(Text, nullable=True)
    expected_outcomes = Column(Text, nullable=True)
    domain = Column(String, nullable=False, default="General")
    status = Column(Enum(ProjectStatus), nullable=False, default=ProjectStatus.pending)
    feedback = Column(Text, nullable=True)
    similarity_score = Column(Float, default=0.0)
    team_name = Column(String, nullable=True)
    # Proposals belong to coordinator-created groups, not to individual
    # students. Legacy rows (pre group-based workflow) keep group_id NULL
    # and remain visible via their member rows.
    group_id = Column(Integer, ForeignKey("groups.id"), nullable=True)
    teacher_id = Column(Integer, ForeignKey("teacher_profiles.id"), nullable=False)
    embedding = Column(Vector(EMBEDDING_DIM), nullable=True)
    academic_year = Column(String, nullable=True)
    semester = Column(String, nullable=True)
    division = Column(String, nullable=True)
    batch = Column(String, nullable=True)
    source = Column(String, nullable=False, default="proposal")
    source_ref = Column(String, nullable=True)
    is_historical = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    reviewed_at = Column(DateTime, nullable=True)

    teacher = relationship("TeacherProfile", back_populates="projects")
    group = relationship("Group", back_populates="proposals")
    members = relationship("ProjectMember", back_populates="project", cascade="all, delete-orphan")
    milestones = relationship("Milestone", back_populates="project", cascade="all, delete-orphan")
    evaluations = relationship("Evaluation", back_populates="project", cascade="all, delete-orphan")
    reviews = relationship("ProposalReview", back_populates="project", cascade="all, delete-orphan",
                           order_by="ProposalReview.created_at")
    final_evaluation = relationship("FinalEvaluation", back_populates="project", uselist=False,
                                    cascade="all, delete-orphan")
    uploads = relationship("ProjectUpload", back_populates="project", cascade="all, delete-orphan",
                           order_by="ProjectUpload.version_number")

    @property
    def teacher_name(self):
        return self.teacher.user.full_name if self.teacher and self.teacher.user else None


class ProjectMember(Base):
    __tablename__ = "project_members"
    __table_args__ = (UniqueConstraint("project_id", "student_id", name="uq_project_student"),)

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=False)
    student_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False)
    is_leader = Column(Boolean, default=False)

    project = relationship("Project", back_populates="members")
    student = relationship("StudentProfile", back_populates="memberships")

    @property
    def student_name(self):
        return self.student.user.full_name if self.student and self.student.user else None

    # Year of study lives ONLY on the student profile (StudentProfile.year,
    # e.g. "FE"/"SE"/"TE"/"BE"). Groups carry no year column, so a group's
    # year is derived from its members — these properties let list endpoints
    # expose it without extra queries per member.
    @property
    def student_year(self):
        return self.student.year if self.student else None

    @property
    def roll_number(self):
        return self.student.roll_number if self.student else None

    @property
    def branch(self):
        return self.student.branch if self.student else None

    @property
    def division(self):
        return self.student.division if self.student else None


class Group(Base):
    __tablename__ = "groups"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    academic_year = Column(String, nullable=True)
    semester = Column(String, nullable=True)
    division = Column(String, nullable=True)
    batch = Column(String, nullable=False)
    mentor_id = Column(Integer, ForeignKey("teacher_profiles.id"), nullable=True)
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    status = Column(Enum(GroupStatus), nullable=False, default=GroupStatus.draft)
    exception_approved = Column(Boolean, nullable=False, default=False)
    exception_reason = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    mentor = relationship("TeacherProfile", back_populates="mentored_groups")
    creator = relationship("User")
    members = relationship("GroupMember", back_populates="group", cascade="all, delete-orphan")
    proposals = relationship("Project", back_populates="group")

    @property
    def mentor_name(self):
        return self.mentor.user.full_name if self.mentor and self.mentor.user else None


class GroupMember(Base):
    __tablename__ = "group_members"
    __table_args__ = (UniqueConstraint("group_id", "student_id", name="uq_group_student"),)

    id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("groups.id"), nullable=False)
    student_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False)
    is_leader = Column(Boolean, default=False)

    group = relationship("Group", back_populates="members")
    student = relationship("StudentProfile", back_populates="group_memberships")

    @property
    def student_name(self):
        return self.student.user.full_name if self.student and self.student.user else None

    # See ProjectMember.student_year: year of study is a student attribute,
    # derived per group from its members, never stored on the group itself.
    @property
    def student_year(self):
        return self.student.year if self.student else None

    @property
    def roll_number(self):
        return self.student.roll_number if self.student else None

    @property
    def branch(self):
        return self.student.branch if self.student else None

    @property
    def division(self):
        return self.student.division if self.student else None


class ProjectIdea(Base):
    """Curated project SUGGESTION for the recommendation engine.

    Deliberately separate from Project (historical/approved work):
    ideas here are never approved or completed projects, are labelled
    source='suggestion' everywhere they are shown, and are scored by
    the rule-based engine in services/recommendation_scoring.py.
    """

    __tablename__ = "project_ideas"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String, nullable=False)
    description = Column(Text, nullable=False)
    domain = Column(String, nullable=False)
    required_skills = Column(JSON, default=list)
    suggested_years = Column(JSON, default=list)
    difficulty = Column(String, nullable=False, default="Beginner")
    technologies = Column(JSON, default=list)
    learning_objectives = Column(JSON, default=list)
    tags = Column(JSON, default=list)
    is_active = Column(Boolean, nullable=False, default=True)
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)


class RosterEntry(Base):
    __tablename__ = "roster_entries"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    full_name = Column(String, nullable=True)
    role = Column(Enum(UserRole), nullable=False, default=UserRole.student)
    year = Column(String, nullable=True)
    branch = Column(String, nullable=True)
    division = Column(String, nullable=True)
    batch = Column(String, nullable=True)
    imported_from = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    title = Column(String, nullable=False)
    body = Column(Text, nullable=True)
    kind = Column(String, nullable=False, default="general")
    related_project_id = Column(Integer, ForeignKey("projects.id"), nullable=True)
    is_read = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)


class Announcement(Base):
    __tablename__ = "announcements"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String, nullable=False)
    body = Column(Text, nullable=False)
    audience = Column(String, nullable=False, default="all")
    audience_value = Column(String, nullable=True)
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)


class SponsoredProject(Base):
    __tablename__ = "sponsored_projects"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String, nullable=False)
    description = Column(Text, nullable=False)
    domain = Column(String, nullable=False, default="General")
    sponsor_name = Column(String, nullable=False)
    seats = Column(Integer, nullable=True)
    status = Column(Enum(SponsoredStatus), nullable=False, default=SponsoredStatus.draft)
    contact_info = Column(Text, nullable=True)
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    applications = relationship("SponsoredApplication", back_populates="sponsored", cascade="all, delete-orphan")


class SponsoredApplication(Base):
    __tablename__ = "sponsored_applications"
    __table_args__ = (UniqueConstraint("sponsored_id", "student_id", name="uq_sponsored_student"),)

    id = Column(Integer, primary_key=True, index=True)
    sponsored_id = Column(Integer, ForeignKey("sponsored_projects.id"), nullable=False)
    student_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False)
    message = Column(Text, nullable=True)
    status = Column(String, nullable=False, default="applied")
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    sponsored = relationship("SponsoredProject", back_populates="applications")
    student = relationship("StudentProfile")


class AuditLog(Base):
    __tablename__ = "audit_log"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    action = Column(String, nullable=False)
    entity_type = Column(String, nullable=True)
    entity_id = Column(Integer, nullable=True)
    details = Column(JSON, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)


DEFAULT_MILESTONE_PHASES = [
    "Requirement Analysis",
    "Research",
    "Design",
    "Development",
    "Testing",
    "Documentation",
]


def phase_unlock_week(phase_index: int, phase_count: int, semester_weeks: int) -> int:
    if phase_count <= 0:
        return 1
    return int(phase_index * semester_weeks / phase_count) + 1


def current_semester_week(started_at) -> int:
    if started_at is None:
        return 1
    return max(1, (datetime.datetime.utcnow() - started_at).days // 7 + 1)


DEFAULT_RUBRIC = [
    {"criterion": "Innovation", "max_marks": 20},
    {"criterion": "Functionality", "max_marks": 25},
    {"criterion": "Code Quality", "max_marks": 20},
    {"criterion": "Documentation", "max_marks": 15},
    {"criterion": "Testing", "max_marks": 10},
    {"criterion": "Presentation", "max_marks": 10},
]

# Mentor final evaluation (migration 0003). This is a per-project mentor
# workflow, NOT an official college rubric: criteria are configurable here
# and the UI says so. Each criterion is scored 1-10; "Overall Remarks" is
# free text on the evaluation itself, not a scored criterion. Total = sum
# of the scored criteria (7 x 10 = 70), percentage = total / 70 * 100.
FINAL_EVALUATION_CRITERIA = [
    "Problem Definition",
    "Innovation",
    "Technical Implementation",
    "Functionality",
    "Complexity",
    "Documentation",
    "Presentation",
]
FINAL_EVALUATION_MIN_SCORE = 1
FINAL_EVALUATION_MAX_SCORE = 10
FINAL_EVALUATION_TOTAL = len(FINAL_EVALUATION_CRITERIA) * FINAL_EVALUATION_MAX_SCORE


class Milestone(Base):
    __tablename__ = "milestones"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=False)
    phase = Column(String, nullable=False)
    order_index = Column(Integer, nullable=False, default=0)
    status = Column(Enum(MilestoneStatus), nullable=False, default=MilestoneStatus.not_started)
    notes = Column(Text, nullable=True)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    project = relationship("Project", back_populates="milestones")


class Evaluation(Base):
    __tablename__ = "evaluations"
    __table_args__ = (UniqueConstraint("project_id", "criterion", name="uq_project_criterion"),)

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=False)
    criterion = Column(String, nullable=False)
    max_marks = Column(Float, nullable=False)
    ai_suggested_score = Column(Float, nullable=True)
    teacher_score = Column(Float, nullable=True)
    comments = Column(Text, nullable=True)

    project = relationship("Project", back_populates="evaluations")


class ProposalReview(Base):
    """Preserved review history for a proposal (migration 0003).

    The Project row keeps only the LATEST feedback (and resubmission clears
    it), so every decision — and the declined feedback snapshot taken at
    resubmission — is appended here first and never overwritten. This is
    what the mentor proposal detail and the student history views read.
    """
    __tablename__ = "proposal_reviews"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=False)
    reviewer_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    status = Column(String, nullable=False)
    feedback = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    project = relationship("Project", back_populates="reviews")
    reviewer = relationship("User")

    @property
    def reviewer_name(self):
        return self.reviewer.full_name if self.reviewer else None


class FinalEvaluation(Base):
    """Mentor final evaluation for an approved project (migration 0003).

    One row per project (unique project_id). Drafts can be saved and edited;
    submitting sets submitted_at. A submitted evaluation can still be updated
    by the same assigned mentor — there is no separate "locked" state, and
    the UI always shows the latest saved state. The legacy `evaluations`
    rubric table is untouched and continues to serve viva/summary views.
    """
    __tablename__ = "final_evaluations"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=False, unique=True)
    teacher_id = Column(Integer, ForeignKey("teacher_profiles.id"), nullable=False)
    status = Column(String, nullable=False, default="draft")
    overall_remarks = Column(Text, nullable=True)
    submitted_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    project = relationship("Project", back_populates="final_evaluation")
    teacher = relationship("TeacherProfile")
    scores = relationship("FinalEvaluationScore", back_populates="final_evaluation",
                          cascade="all, delete-orphan")

    @property
    def total(self):
        return sum(s.score for s in self.scores if s.score is not None)

    @property
    def percent(self):
        if not FINAL_EVALUATION_TOTAL:
            return 0.0
        return round(100.0 * self.total / FINAL_EVALUATION_TOTAL, 1)


class FinalEvaluationScore(Base):
    __tablename__ = "final_evaluation_scores"
    __table_args__ = (UniqueConstraint("final_evaluation_id", "criterion", name="uq_final_eval_criterion"),)

    id = Column(Integer, primary_key=True, index=True)
    final_evaluation_id = Column(Integer, ForeignKey("final_evaluations.id"), nullable=False)
    criterion = Column(String, nullable=False)
    score = Column(Float, nullable=True)

    final_evaluation = relationship("FinalEvaluation", back_populates="scores")


class ProjectUpload(Base):
    __tablename__ = "project_uploads"
    __table_args__ = (UniqueConstraint("project_id", "version_number", name="uq_project_version"),)

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=False)
    version_number = Column(Integer, nullable=False)
    uploaded_by_id = Column(Integer, ForeignKey("student_profiles.id"), nullable=False)
    original_filename = Column(String, nullable=False)
    storage_path = Column(String, nullable=False)
    file_count = Column(Integer, nullable=False, default=0)
    total_size_bytes = Column(Integer, nullable=False, default=0)
    file_manifest = Column(JSON, nullable=False, default=list)
    notes = Column(Text, nullable=True)
    files_added = Column(JSON, nullable=False, default=list)
    files_modified = Column(JSON, nullable=False, default=list)
    files_removed = Column(JSON, nullable=False, default=list)
    ai_progress_summary = Column(Text, nullable=True)
    ai_progress_source = Column(String, nullable=True)
    ai_activity_level = Column(String, nullable=True)
    uploaded_at = Column(DateTime, default=datetime.datetime.utcnow)

    project = relationship("Project", back_populates="uploads")
    uploaded_by = relationship("StudentProfile")

    @property
    def uploaded_by_name(self):
        return self.uploaded_by.user.full_name if self.uploaded_by and self.uploaded_by.user else None


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    token_hash = Column(String, nullable=False, unique=True, index=True)
    expires_at = Column(DateTime, nullable=False)
    used = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)


class EmailVerificationToken(Base):
    __tablename__ = "email_verification_tokens"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    token_hash = Column(String, nullable=False, unique=True, index=True)
    expires_at = Column(DateTime, nullable=False)
    used = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
