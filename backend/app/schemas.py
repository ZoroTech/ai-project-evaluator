import datetime
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from .models import GroupStatus, MilestoneStatus, ProjectStatus, SponsoredStatus, UserRole


# The fixed domain dropdown for new proposals (frontend and backend share
# these exact values). Historical archive records keep their original
# domains — this list only governs new submissions.
PROJECT_DOMAINS = (
    "Artificial Intelligence & Machine Learning",
    "Web Development",
    "Mobile Application Development",
    "Internet of Things & Embedded Systems",
    "Data Science & Analytics",
    "Cybersecurity & Networks",
    "Other / Interdisciplinary",
)


def _validate_domain(value: Optional[str]) -> Optional[str]:
    if value is not None and value not in PROJECT_DOMAINS:
        raise ValueError(f"Domain must be one of: {', '.join(PROJECT_DOMAINS)}")
    return value


class UserRegister(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)
    full_name: str
    role: UserRole
    roll_number: Optional[str] = None
    branch: Optional[str] = None
    year: Optional[str] = None
    division: Optional[str] = None
    batch: Optional[str] = None
    department: Optional[str] = None


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str = Field(min_length=8)


class VerifyEmailRequest(BaseModel):
    token: str


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: UserRole
    user_id: int
    full_name: str


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str
    full_name: str
    role: UserRole
    email_verified: bool = False
    is_active: bool = True


class AdminUserCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)
    full_name: str
    role: UserRole
    department: Optional[str] = None
    # Student profile fields, used when the admin creates a student account
    # (student self-registration is disabled, so this is how students get
    # their profile data).
    roll_number: Optional[str] = None
    branch: Optional[str] = None
    year: Optional[str] = None
    division: Optional[str] = None
    batch: Optional[str] = None


class CoordinatorReplace(BaseModel):
    """Appoint the single coordinator. Either promote an existing user
    (user_id) or create a fresh coordinator account (email + full_name +
    password). The previous coordinator, if any, is demoted to teacher."""
    user_id: Optional[int] = None
    email: Optional[EmailStr] = None
    full_name: Optional[str] = None
    password: Optional[str] = Field(default=None, min_length=8)


class StudentProfileUpdate(BaseModel):
    roll_number: Optional[str] = None
    branch: Optional[str] = None
    # Accepted for backward compatibility but IGNORED by PUT /students/me:
    # a student cannot change their own registered academic year. Only
    # the admin year-update route may change it.
    year: Optional[str] = None
    division: Optional[str] = None
    batch: Optional[str] = None
    skills: Optional[List[str]] = None
    interests: Optional[List[str]] = None
    github_url: Optional[str] = None
    preferred_domains: Optional[List[str]] = None
    experience_level: Optional[str] = None
    preferred_technologies: Optional[List[str]] = None

    @field_validator("experience_level", mode="after")
    @classmethod
    def _check_level(cls, v):
        if v is not None and v not in DIFFICULTY_LEVELS:
            raise ValueError(f"Experience level must be one of: {', '.join(DIFFICULTY_LEVELS)}")
        return v

    @field_validator("preferred_domains", mode="after")
    @classmethod
    def _check_domains(cls, v):
        if v is not None:
            bad = [d for d in v if d not in PROJECT_DOMAINS]
            if bad:
                raise ValueError(f"Preferred domains must be from the fixed domain list, got: {bad}")
        return v


class StudentProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    roll_number: Optional[str]
    branch: Optional[str]
    year: Optional[str]
    division: Optional[str] = None
    batch: Optional[str] = None
    skills: List[str]
    interests: List[str]
    github_url: Optional[str]
    preferred_domains: List[str] = []
    experience_level: Optional[str] = None
    preferred_technologies: List[str] = []
    user: UserOut


class AdminStudentProfileUpdate(BaseModel):
    """Administrative profile update: the ONLY route that may change a
    student's registered academic year."""

    year: Optional[str] = None
    division: Optional[str] = None
    batch: Optional[str] = None
    skills: Optional[List[str]] = None
    interests: Optional[List[str]] = None
    preferred_domains: Optional[List[str]] = None
    experience_level: Optional[str] = None
    preferred_technologies: Optional[List[str]] = None

    @field_validator("experience_level", mode="after")
    @classmethod
    def _check_level(cls, v):
        if v is not None and v not in DIFFICULTY_LEVELS:
            raise ValueError(f"Experience level must be one of: {', '.join(DIFFICULTY_LEVELS)}")
        return v

    @field_validator("preferred_domains", mode="after")
    @classmethod
    def _check_domains(cls, v):
        if v is not None:
            bad = [d for d in v if d not in PROJECT_DOMAINS]
            if bad:
                raise ValueError(f"Preferred domains must be from the fixed domain list, got: {bad}")
        return v


# --- Project recommendation ideas (suggestions, NOT historical projects) ---

PROPOSAL_DOMAINS = list(PROJECT_DOMAINS)
ACADEMIC_YEARS = ["FE", "SE", "TE", "BE"]
DIFFICULTY_LEVELS = ["Beginner", "Intermediate", "Advanced"]


class ProjectIdeaBase(BaseModel):
    title: str
    description: str
    domain: str
    required_skills: List[str] = []
    suggested_years: List[str] = []
    difficulty: str = "Beginner"
    technologies: List[str] = []
    learning_objectives: List[str] = []
    tags: List[str] = []

    @field_validator("domain", mode="after")
    @classmethod
    def _check_domain(cls, v):
        return _validate_domain(v)

    @field_validator("difficulty", mode="after")
    @classmethod
    def _check_difficulty(cls, v):
        if v is not None and v not in DIFFICULTY_LEVELS:
            raise ValueError(f"Difficulty must be one of: {', '.join(DIFFICULTY_LEVELS)}")
        return v

    @field_validator("suggested_years", mode="after")
    @classmethod
    def _check_years(cls, v):
        if v is not None:
            bad = [y for y in v if y not in ACADEMIC_YEARS]
            if bad:
                raise ValueError(f"Suggested years must be a subset of {ACADEMIC_YEARS}, got: {bad}")
        return v


class ProjectIdeaCreate(ProjectIdeaBase):
    pass


class ProjectIdeaUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    domain: Optional[str] = None
    required_skills: Optional[List[str]] = None
    suggested_years: Optional[List[str]] = None
    difficulty: Optional[str] = None
    technologies: Optional[List[str]] = None
    learning_objectives: Optional[List[str]] = None
    tags: Optional[List[str]] = None
    is_active: Optional[bool] = None

    @field_validator("domain", mode="after")
    @classmethod
    def _check_domain(cls, v):
        return _validate_domain(v)

    @field_validator("difficulty", mode="after")
    @classmethod
    def _check_difficulty(cls, v):
        if v is not None and v not in DIFFICULTY_LEVELS:
            raise ValueError(f"Difficulty must be one of: {', '.join(DIFFICULTY_LEVELS)}")
        return v

    @field_validator("suggested_years", mode="after")
    @classmethod
    def _check_years(cls, v):
        if v is not None:
            bad = [y for y in v if y not in ACADEMIC_YEARS]
            if bad:
                raise ValueError(f"Suggested years must be a subset of {ACADEMIC_YEARS}, got: {bad}")
        return v


class ProjectIdeaOut(ProjectIdeaBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    is_active: bool = True
    created_by_id: Optional[int] = None


class ScoreBreakdown(BaseModel):
    skills: float
    domain: float
    interests: float
    year: float
    difficulty: float


class ScoredProjectIdeaOut(ProjectIdeaOut):
    overall: float
    breakdown: ScoreBreakdown
    matching_skills: List[str] = []
    missing_skills: List[str] = []
    explanation: str
    source: str = "suggestion"


class TeacherOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    department: Optional[str]
    user: UserOut


class TeacherUpdate(BaseModel):
    department: Optional[str] = None


class ProjectCreate(BaseModel):
    """Group-based proposal submission. The group, its members and its
    mentor are resolved server-side from the caller's group — the payload
    carries no mentor choice and no member list, because students cannot
    choose either."""
    title: str
    description: str
    domain: str
    # Optional detail fields (mentor redesign). Extra context for the
    # mentor's review only — never used to auto-reject a proposal.
    problem_statement: Optional[str] = None
    proposed_solution: Optional[str] = None
    technologies: Optional[str] = None
    expected_outcomes: Optional[str] = None

    @field_validator("domain", mode="after")
    @classmethod
    def _check_domain(cls, value: str) -> str:
        return _validate_domain(value)  # type: ignore[return-value]


class ProjectReview(BaseModel):
    status: ProjectStatus
    feedback: Optional[str] = None


class ProjectResubmit(BaseModel):
    title: str
    description: str
    domain: Optional[str] = None
    problem_statement: Optional[str] = None
    proposed_solution: Optional[str] = None
    technologies: Optional[str] = None
    expected_outcomes: Optional[str] = None

    @field_validator("domain", mode="after")
    @classmethod
    def _check_domain(cls, value: Optional[str]) -> Optional[str]:
        return _validate_domain(value)


class SimilarityCheckRequest(BaseModel):
    """A draft proposal to compare — checking similarity never submits
    anything and never changes any status."""
    title: str
    description: str
    domain: Optional[str] = None


class SimilarityCheckResult(BaseModel):
    project_id: int
    title: str
    domain: str
    academic_year: Optional[str] = None
    semester: Optional[str] = None
    description_similarity: float
    source: str = "similarity"


class SimilarityCheckResponse(BaseModel):
    results: List[SimilarityCheckResult] = []
    # Set when the best match is highly similar (>= 70%).
    warning: Optional[str] = None
    suggestions: List[str] = []
    # "ai" when an LLM produced the suggestions, else "rule".
    suggestions_source: str = "rule"


class AddMemberRequest(BaseModel):
    student_id: int


class MoveMemberRequest(BaseModel):
    to_project_id: int


class SetLeaderRequest(BaseModel):
    student_id: int


class TeamNameUpdate(BaseModel):
    team_name: Optional[str] = None


class ProjectMemberOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    student_id: int
    is_leader: bool
    student_name: Optional[str] = None
    # Year of study comes from the student profile (FE/SE/TE/BE). Exposed
    # on members so a group's year can be derived without extra calls —
    # groups carry no year column of their own.
    student_year: Optional[str] = None
    roll_number: Optional[str] = None
    branch: Optional[str] = None
    division: Optional[str] = None


class ProjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    description: str
    problem_statement: Optional[str] = None
    proposed_solution: Optional[str] = None
    technologies: Optional[str] = None
    expected_outcomes: Optional[str] = None
    domain: str
    status: ProjectStatus
    feedback: Optional[str]
    similarity_score: float
    group_id: Optional[int] = None
    teacher_id: int
    teacher_name: Optional[str] = None
    team_name: Optional[str] = None
    academic_year: Optional[str] = None
    semester: Optional[str] = None
    division: Optional[str] = None
    batch: Optional[str] = None
    source: str = "proposal"
    is_historical: bool = False
    created_at: datetime.datetime
    reviewed_at: Optional[datetime.datetime]
    members: List[ProjectMemberOut] = []


class MilestoneOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    project_id: int
    phase: str
    order_index: int
    status: MilestoneStatus
    notes: Optional[str]
    updated_at: datetime.datetime
    unlocks_at_week: Optional[int] = None
    current_week: Optional[int] = None


class MilestoneUpdate(BaseModel):
    status: MilestoneStatus
    notes: Optional[str] = None


class MilestoneCreate(BaseModel):
    """Mentor (or student) adds a custom milestone/task to an approved
    project. The phase is free text so mentors can add work the six
    seeded phases don't cover; order_index is assigned server-side."""
    phase: str
    notes: Optional[str] = None


class EvaluationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    project_id: int
    criterion: str
    max_marks: float
    ai_suggested_score: Optional[float]
    teacher_score: Optional[float]
    comments: Optional[str]


class EvaluationScoreUpdate(BaseModel):
    teacher_score: float
    comments: Optional[str] = None


class RecommendationOut(BaseModel):
    project_id: int
    title: str
    domain: str
    match_score: float
    reason: str
    source: str = "similarity"


class AIReviewOut(BaseModel):
    summary: str
    strengths: List[str]
    improvements: List[str]
    health_score: float
    source: str


class SimilarProjectOut(BaseModel):
    project_id: int
    title: str
    domain: str
    description_similarity: float
    code_similarity: Optional[float] = None
    source: str = "similarity"
    # Added by the mentor redesign so the proposal detail can show the
    # TOP matches with year and description, not just title/domain/score.
    academic_year: Optional[str] = None
    semester: Optional[str] = None
    description: Optional[str] = None
    is_historical: bool = False


class ProposalReviewOut(BaseModel):
    """One preserved review decision. The project row keeps only the
    latest feedback; this table is the full history (including the
    declined-feedback snapshot taken when a proposal is resubmitted)."""
    model_config = ConfigDict(from_attributes=True)
    id: int
    project_id: int
    reviewer_id: Optional[int] = None
    reviewer_name: Optional[str] = None
    status: str
    feedback: Optional[str] = None
    created_at: datetime.datetime


class FinalEvaluationScoreOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    criterion: str
    score: Optional[float] = None


class FinalEvaluationOut(BaseModel):
    """Mentor final evaluation for one approved project. Criteria are the
    configurable FINAL_EVALUATION_CRITERIA (7 x 1-10, total 70); overall
    remarks are free text, not a scored criterion. This is a mentor
    workflow, not an official college rubric — the UI says so."""
    model_config = ConfigDict(from_attributes=True)
    id: int
    project_id: int
    teacher_id: int
    status: str
    overall_remarks: Optional[str] = None
    submitted_at: Optional[datetime.datetime] = None
    created_at: datetime.datetime
    updated_at: datetime.datetime
    scores: List[FinalEvaluationScoreOut] = []
    total: float = 0.0
    percent: float = 0.0
    total_max: int = 70


class FinalEvaluationUpdate(BaseModel):
    """Scores keyed by criterion name; unknown criteria and out-of-range
    scores are rejected server-side. submit=True moves a draft to
    submitted (sets submitted_at); submitting again just updates."""
    scores: dict = Field(default_factory=dict)
    overall_remarks: Optional[str] = None
    submit: bool = False


class FinalEvaluationDetail(BaseModel):
    """What the mentor Final Evaluation page loads for one project: the
    configurable criteria plus the mentor's existing evaluation, if any.
    Unscored criteria simply have no row yet — the page merges them."""
    criteria: List[str] = []
    score_min: int = 1
    score_max: int = 10
    total_max: int = 70
    evaluation: Optional[FinalEvaluationOut] = None


class ProjectUploadOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    project_id: int
    version_number: int
    uploaded_by_id: int
    uploaded_by_name: Optional[str] = None
    original_filename: str
    file_count: int
    total_size_bytes: int
    file_manifest: list
    notes: Optional[str]
    files_added: list
    files_modified: list
    files_removed: list
    ai_progress_summary: Optional[str]
    ai_progress_source: Optional[str]
    ai_activity_level: Optional[str]
    uploaded_at: datetime.datetime


class GroupCreate(BaseModel):
    name: str
    batch: str
    academic_year: Optional[str] = None
    semester: Optional[str] = None
    division: Optional[str] = None
    mentor_id: Optional[int] = None
    member_student_ids: List[int] = Field(default_factory=list)


class GroupMemberOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    student_id: int
    is_leader: bool
    student_name: Optional[str] = None
    # Year of study from the student profile — see ProjectMemberOut.
    student_year: Optional[str] = None
    roll_number: Optional[str] = None
    branch: Optional[str] = None
    division: Optional[str] = None


class GroupOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    academic_year: Optional[str]
    semester: Optional[str] = None
    division: Optional[str]
    batch: str
    mentor_id: Optional[int]
    mentor_name: Optional[str] = None
    status: GroupStatus
    exception_approved: bool
    exception_reason: Optional[str]
    created_at: datetime.datetime
    members: List[GroupMemberOut] = []


class GroupExceptionApproval(BaseModel):
    approved: bool = True
    reason: Optional[str] = None


class GroupMentorUpdate(BaseModel):
    mentor_id: int


class GroupLeaderUpdate(BaseModel):
    student_id: int


class RosterEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str
    full_name: Optional[str]
    role: UserRole
    year: Optional[str]
    branch: Optional[str]
    division: Optional[str]
    batch: Optional[str]
    imported_from: Optional[str]
    created_at: datetime.datetime


class RosterImportResult(BaseModel):
    inserted: int
    updated: int
    skipped: int
    errors: List[str] = []


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    body: Optional[str]
    kind: str
    related_project_id: Optional[int]
    is_read: bool
    created_at: datetime.datetime


class AnnouncementCreate(BaseModel):
    title: str
    body: str
    audience: str = "all"
    audience_value: Optional[str] = None


class AnnouncementOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    body: str
    audience: str
    audience_value: Optional[str]
    created_by_id: int
    is_active: bool
    created_at: datetime.datetime


class SponsoredCreate(BaseModel):
    title: str
    description: str
    domain: Optional[str] = "General"
    sponsor_name: str
    seats: Optional[int] = None


class SponsoredStatusUpdate(BaseModel):
    status: SponsoredStatus


class SponsoredOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    description: str
    domain: str
    sponsor_name: str
    seats: Optional[int]
    status: SponsoredStatus
    created_at: datetime.datetime


class SponsoredAdminOut(SponsoredOut):
    contact_info: Optional[str] = None


class SponsoredApplicationCreate(BaseModel):
    message: Optional[str] = None


class SponsoredApplicationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    sponsored_id: int
    student_id: int
    message: Optional[str]
    status: str
    created_at: datetime.datetime
