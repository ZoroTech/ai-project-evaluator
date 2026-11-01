"""Initial schema: users, profiles, projects, groups, roster, notifications,
announcements, sponsored projects, milestones, evaluations, uploads, tokens,
audit log. pgvector extension + HNSW cosine index on project embeddings.

Revision ID: 0001
"""
import sqlalchemy as sa
from alembic import op
from pgvector.sqlalchemy import Vector

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")

    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("email", sa.String(), nullable=False),
        sa.Column("hashed_password", sa.String(), nullable=True),
        sa.Column("full_name", sa.String(), nullable=False),
        sa.Column("role", sa.Enum("student", "teacher", "admin", "coordinator", name="userrole"), nullable=False),
        sa.Column("auth_provider", sa.String(), nullable=False, server_default="password"),
        sa.Column("email_verified", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.UniqueConstraint("email"),
    )
    op.create_index("ix_users_email", "users", ["email"])
    op.create_index("ix_users_id", "users", ["id"])

    op.create_table(
        "student_profiles",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False, unique=True),
        sa.Column("roll_number", sa.String(), nullable=True),
        sa.Column("branch", sa.String(), nullable=True),
        sa.Column("year", sa.String(), nullable=True),
        sa.Column("division", sa.String(), nullable=True),
        sa.Column("batch", sa.String(), nullable=True),
        sa.Column("skills", sa.JSON(), nullable=True),
        sa.Column("interests", sa.JSON(), nullable=True),
        sa.Column("github_url", sa.String(), nullable=True),
    )
    op.create_index("ix_student_profiles_id", "student_profiles", ["id"])

    op.create_table(
        "teacher_profiles",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False, unique=True),
        sa.Column("department", sa.String(), nullable=True),
    )
    op.create_index("ix_teacher_profiles_id", "teacher_profiles", ["id"])

    op.create_table(
        "projects",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("title", sa.String(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("domain", sa.String(), nullable=False, server_default="General"),
        sa.Column("status", sa.Enum("pending", "approved", "declined", "rejected", name="projectstatus"),
                  nullable=False, server_default="pending"),
        sa.Column("feedback", sa.Text(), nullable=True),
        sa.Column("similarity_score", sa.Float(), nullable=True, server_default="0"),
        sa.Column("team_name", sa.String(), nullable=True),
        sa.Column("teacher_id", sa.Integer(), sa.ForeignKey("teacher_profiles.id"), nullable=False),
        sa.Column("embedding", Vector(1536), nullable=True),
        sa.Column("academic_year", sa.String(), nullable=True),
        sa.Column("division", sa.String(), nullable=True),
        sa.Column("batch", sa.String(), nullable=True),
        sa.Column("source", sa.String(), nullable=False, server_default="proposal"),
        sa.Column("source_ref", sa.String(), nullable=True),
        sa.Column("is_historical", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_projects_id", "projects", ["id"])
    op.create_index(
        "ix_projects_embedding_hnsw", "projects", ["embedding"],
        postgresql_using="hnsw", postgresql_ops={"embedding": "vector_cosine_ops"},
    )

    op.create_table(
        "project_members",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("project_id", sa.Integer(), sa.ForeignKey("projects.id"), nullable=False),
        sa.Column("student_id", sa.Integer(), sa.ForeignKey("student_profiles.id"), nullable=False),
        sa.Column("is_leader", sa.Boolean(), nullable=True, server_default="false"),
        sa.UniqueConstraint("project_id", "student_id", name="uq_project_student"),
    )
    op.create_index("ix_project_members_id", "project_members", ["id"])

    op.create_table(
        "groups",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("academic_year", sa.String(), nullable=True),
        sa.Column("division", sa.String(), nullable=True),
        sa.Column("batch", sa.String(), nullable=False),
        sa.Column("mentor_id", sa.Integer(), sa.ForeignKey("teacher_profiles.id"), nullable=True),
        sa.Column("created_by_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("status", sa.Enum("draft", "needs_review", "active", "archived", name="groupstatus"),
                  nullable=False, server_default="draft"),
        sa.Column("exception_approved", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("exception_reason", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_groups_id", "groups", ["id"])

    op.create_table(
        "group_members",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("group_id", sa.Integer(), sa.ForeignKey("groups.id"), nullable=False),
        sa.Column("student_id", sa.Integer(), sa.ForeignKey("student_profiles.id"), nullable=False),
        sa.Column("is_leader", sa.Boolean(), nullable=True, server_default="false"),
        sa.UniqueConstraint("group_id", "student_id", name="uq_group_student"),
    )
    op.create_index("ix_group_members_id", "group_members", ["id"])

    op.create_table(
        "roster_entries",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("email", sa.String(), nullable=False),
        sa.Column("full_name", sa.String(), nullable=True),
        sa.Column("role", sa.Enum("student", "teacher", "admin", "coordinator", name="userrole"),
                  nullable=False, server_default="student"),
        sa.Column("year", sa.String(), nullable=True),
        sa.Column("branch", sa.String(), nullable=True),
        sa.Column("division", sa.String(), nullable=True),
        sa.Column("batch", sa.String(), nullable=True),
        sa.Column("imported_from", sa.String(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.UniqueConstraint("email"),
    )
    op.create_index("ix_roster_entries_email", "roster_entries", ["email"])
    op.create_index("ix_roster_entries_id", "roster_entries", ["id"])

    op.create_table(
        "notifications",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("title", sa.String(), nullable=False),
        sa.Column("body", sa.Text(), nullable=True),
        sa.Column("kind", sa.String(), nullable=False, server_default="general"),
        sa.Column("related_project_id", sa.Integer(), sa.ForeignKey("projects.id"), nullable=True),
        sa.Column("is_read", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_notifications_id", "notifications", ["id"])

    op.create_table(
        "announcements",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("title", sa.String(), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("audience", sa.String(), nullable=False, server_default="all"),
        sa.Column("audience_value", sa.String(), nullable=True),
        sa.Column("created_by_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_announcements_id", "announcements", ["id"])

    op.create_table(
        "sponsored_projects",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("title", sa.String(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("domain", sa.String(), nullable=False, server_default="General"),
        sa.Column("sponsor_name", sa.String(), nullable=False),
        sa.Column("seats", sa.Integer(), nullable=True),
        sa.Column("status", sa.Enum("draft", "published", "closed", "archived", name="sponsoredstatus"),
                  nullable=False, server_default="draft"),
        sa.Column("contact_info", sa.Text(), nullable=True),
        sa.Column("created_by_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_sponsored_projects_id", "sponsored_projects", ["id"])

    op.create_table(
        "sponsored_applications",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("sponsored_id", sa.Integer(), sa.ForeignKey("sponsored_projects.id"), nullable=False),
        sa.Column("student_id", sa.Integer(), sa.ForeignKey("student_profiles.id"), nullable=False),
        sa.Column("message", sa.Text(), nullable=True),
        sa.Column("status", sa.String(), nullable=False, server_default="applied"),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.UniqueConstraint("sponsored_id", "student_id", name="uq_sponsored_student"),
    )
    op.create_index("ix_sponsored_applications_id", "sponsored_applications", ["id"])

    op.create_table(
        "audit_log",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("action", sa.String(), nullable=False),
        sa.Column("entity_type", sa.String(), nullable=True),
        sa.Column("entity_id", sa.Integer(), nullable=True),
        sa.Column("details", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_audit_log_id", "audit_log", ["id"])

    op.create_table(
        "milestones",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("project_id", sa.Integer(), sa.ForeignKey("projects.id"), nullable=False),
        sa.Column("phase", sa.String(), nullable=False),
        sa.Column("order_index", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.Enum("not_started", "in_progress", "completed", name="milestonestatus"),
                  nullable=False, server_default="not_started"),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_milestones_id", "milestones", ["id"])

    op.create_table(
        "evaluations",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("project_id", sa.Integer(), sa.ForeignKey("projects.id"), nullable=False),
        sa.Column("criterion", sa.String(), nullable=False),
        sa.Column("max_marks", sa.Float(), nullable=False),
        sa.Column("ai_suggested_score", sa.Float(), nullable=True),
        sa.Column("teacher_score", sa.Float(), nullable=True),
        sa.Column("comments", sa.Text(), nullable=True),
        sa.UniqueConstraint("project_id", "criterion", name="uq_project_criterion"),
    )
    op.create_index("ix_evaluations_id", "evaluations", ["id"])

    op.create_table(
        "project_uploads",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("project_id", sa.Integer(), sa.ForeignKey("projects.id"), nullable=False),
        sa.Column("version_number", sa.Integer(), nullable=False),
        sa.Column("uploaded_by_id", sa.Integer(), sa.ForeignKey("student_profiles.id"), nullable=False),
        sa.Column("original_filename", sa.String(), nullable=False),
        sa.Column("storage_path", sa.String(), nullable=False),
        sa.Column("file_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("total_size_bytes", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("file_manifest", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("files_added", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("files_modified", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("files_removed", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("ai_progress_summary", sa.Text(), nullable=True),
        sa.Column("ai_progress_source", sa.String(), nullable=True),
        sa.Column("ai_activity_level", sa.String(), nullable=True),
        sa.Column("uploaded_at", sa.DateTime(), nullable=True),
        sa.UniqueConstraint("project_id", "version_number", name="uq_project_version"),
    )
    op.create_index("ix_project_uploads_id", "project_uploads", ["id"])

    op.create_table(
        "password_reset_tokens",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("token_hash", sa.String(), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("used", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.UniqueConstraint("token_hash"),
    )
    op.create_index("ix_password_reset_tokens_id", "password_reset_tokens", ["id"])
    op.create_index("ix_password_reset_tokens_token_hash", "password_reset_tokens", ["token_hash"])

    op.create_table(
        "email_verification_tokens",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("token_hash", sa.String(), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("used", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.UniqueConstraint("token_hash"),
    )
    op.create_index("ix_email_verification_tokens_id", "email_verification_tokens", ["id"])
    op.create_index("ix_email_verification_tokens_token_hash", "email_verification_tokens", ["token_hash"])


def downgrade() -> None:
    for table in (
        "email_verification_tokens", "password_reset_tokens", "project_uploads",
        "evaluations", "milestones", "audit_log", "sponsored_applications",
        "sponsored_projects", "announcements", "notifications", "roster_entries",
        "group_members", "groups", "project_members", "projects",
        "teacher_profiles", "student_profiles", "users",
    ):
        op.drop_table(table)
    op.execute("DROP EXTENSION IF EXISTS vector")
