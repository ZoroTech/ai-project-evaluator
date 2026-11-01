"""Project recommendation engine (separate from similarity detection).

- student_profiles gains preferred_domains, experience_level and
  preferred_technologies. The year column is NOT touched: the student
  self-update route ignores year, and only the admin route may change it.
- New project_ideas table: curated SUGGESTIONS, never historical or
  approved projects. Ideas are scored at request time by the pure
  rule-based service in app/services/recommendation_scoring.py (no LLM,
  no cache), so no score column is stored here.

No existing table is dropped, truncated, or recreated.
"""

from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("student_profiles", sa.Column("preferred_domains", sa.JSON(), nullable=True))
    op.add_column("student_profiles", sa.Column("experience_level", sa.String(), nullable=True))
    op.add_column("student_profiles", sa.Column("preferred_technologies", sa.JSON(), nullable=True))

    op.create_table(
        "project_ideas",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("domain", sa.String(), nullable=False),
        sa.Column("required_skills", sa.JSON(), nullable=True),
        sa.Column("suggested_years", sa.JSON(), nullable=True),
        sa.Column("difficulty", sa.String(), nullable=False, server_default="Beginner"),
        sa.Column("technologies", sa.JSON(), nullable=True),
        sa.Column("learning_objectives", sa.JSON(), nullable=True),
        sa.Column("tags", sa.JSON(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_by_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["created_by_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_project_ideas_id", "project_ideas", ["id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_project_ideas_id", table_name="project_ideas")
    op.drop_table("project_ideas")
    op.drop_column("student_profiles", "preferred_technologies")
    op.drop_column("student_profiles", "experience_level")
    op.drop_column("student_profiles", "preferred_domains")
