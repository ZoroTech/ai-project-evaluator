"""Mentor role redesign.

- projects gains four optional proposal detail fields (problem_statement,
  proposed_solution, technologies, expected_outcomes) so the mentor
  proposal detail can show more than title/description/domain. All
  nullable: older proposals simply have no detail, and the UI shows the
  description alone for them. Nothing here auto-rejects anything.
- proposal_reviews preserves every review decision (and the declined
  feedback snapshot taken at resubmission). The projects.feedback column
  keeps only the latest feedback and is cleared on resubmission, so
  history would otherwise be lost.
- final_evaluations + final_evaluation_scores implement the mentor final
  evaluation workflow: one evaluation per approved project, draft or
  submitted, seven criteria scored 1-10 plus free-text overall remarks.
  The legacy `evaluations` rubric table is untouched — it continues to
  serve viva/summary views and approval seeding.

No existing table is dropped, truncated, or recreated, and no existing
column is altered: this migration only adds.
"""

from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("problem_statement", sa.Text(), nullable=True))
    op.add_column("projects", sa.Column("proposed_solution", sa.Text(), nullable=True))
    op.add_column("projects", sa.Column("technologies", sa.Text(), nullable=True))
    op.add_column("projects", sa.Column("expected_outcomes", sa.Text(), nullable=True))

    op.create_table(
        "proposal_reviews",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("reviewer_id", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(), nullable=False),
        sa.Column("feedback", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ),
        sa.ForeignKeyConstraint(["reviewer_id"], ["users.id"], ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_proposal_reviews_id", "proposal_reviews", ["id"], unique=False)
    op.create_index("ix_proposal_reviews_project_id", "proposal_reviews", ["project_id"], unique=False)

    op.create_table(
        "final_evaluations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("teacher_id", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(), nullable=False, server_default="draft"),
        sa.Column("overall_remarks", sa.Text(), nullable=True),
        sa.Column("submitted_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ),
        sa.ForeignKeyConstraint(["teacher_id"], ["teacher_profiles.id"], ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("project_id", name="uq_final_eval_project"),
    )
    op.create_index("ix_final_evaluations_id", "final_evaluations", ["id"], unique=False)

    op.create_table(
        "final_evaluation_scores",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("final_evaluation_id", sa.Integer(), nullable=False),
        sa.Column("criterion", sa.String(), nullable=False),
        sa.Column("score", sa.Float(), nullable=True),
        sa.ForeignKeyConstraint(["final_evaluation_id"], ["final_evaluations.id"], ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("final_evaluation_id", "criterion", name="uq_final_eval_criterion"),
    )
    op.create_index("ix_final_evaluation_scores_id", "final_evaluation_scores", ["id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_final_evaluation_scores_id", table_name="final_evaluation_scores")
    op.drop_table("final_evaluation_scores")
    op.drop_index("ix_final_evaluations_id", table_name="final_evaluations")
    op.drop_table("final_evaluations")
    op.drop_index("ix_proposal_reviews_project_id", table_name="proposal_reviews")
    op.drop_index("ix_proposal_reviews_id", table_name="proposal_reviews")
    op.drop_table("proposal_reviews")
    op.drop_column("projects", "expected_outcomes")
    op.drop_column("projects", "technologies")
    op.drop_column("projects", "proposed_solution")
    op.drop_column("projects", "problem_statement")
