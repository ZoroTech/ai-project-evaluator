"""Group-based proposals.

Proposals belong to coordinator-created groups, not to individual students:
- projects.group_id links each proposal to its group (nullable so legacy
  rows created before this workflow keep working via their member rows).
- groups.semester / projects.semester store the semester shown on the
  dashboard and on historical project cards (nullable: the 80-record
  archive extract has no semester, and inventing one would be fabrication).
- projectstatus gains under_review (mentor is looking at the proposal)
  and not_selected (closed because another proposal from the same group
  was approved — only one approval per group).

PostgreSQL cannot add an enum value inside a transaction block, so the
ALTER TYPE statements run in autocommit blocks; the column additions run
in the migration transaction as usual.
"""

from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE projectstatus ADD VALUE IF NOT EXISTS 'under_review'")
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE projectstatus ADD VALUE IF NOT EXISTS 'not_selected'")
    op.add_column("projects", sa.Column("group_id", sa.Integer(), nullable=True))
    op.create_foreign_key("fk_projects_group_id", "projects", "groups", ["group_id"], ["id"])
    op.add_column("projects", sa.Column("semester", sa.String(), nullable=True))
    op.add_column("groups", sa.Column("semester", sa.String(), nullable=True))


def downgrade() -> None:
    op.drop_column("groups", "semester")
    op.drop_column("projects", "semester")
    op.drop_constraint("fk_projects_group_id", "projects", type_="foreignkey")
    op.drop_column("projects", "group_id")
    # PostgreSQL cannot remove individual enum values; the added values
    # stay harmlessly unused after a downgrade.
