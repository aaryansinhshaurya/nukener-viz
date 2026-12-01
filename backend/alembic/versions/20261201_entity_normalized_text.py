"""Store the normalized form of each entity mention."""

from alembic import op
import sqlalchemy as sa

revision = "20261201_entity_normalized_text"
down_revision = "20261013_optional_entity_offsets"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("entities", sa.Column("normalized_text", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("entities", "normalized_text")
