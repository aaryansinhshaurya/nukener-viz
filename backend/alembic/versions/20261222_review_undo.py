"""Allow review history to record an undo as a null verdict."""

from alembic import op

revision = "20261222_review_undo"
down_revision = "20261201_entity_normalized_text"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("reviews", "verdict", nullable=True)


def downgrade() -> None:
    op.alter_column("reviews", "verdict", nullable=False)
