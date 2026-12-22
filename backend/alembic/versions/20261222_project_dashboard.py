"""Track project edits, archives, and personal stars."""

from alembic import op
import sqlalchemy as sa

revision = "20261222_project_dashboard"
down_revision = "20261222_review_undo"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("project_members", sa.Column("starred", sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column("projects", sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True))
    op.execute("""
        WITH activity AS (
            SELECT id AS project_id, created_at FROM projects
            UNION ALL
            SELECT project_id, created_at FROM documents
            UNION ALL
            SELECT project_id, created_at FROM project_versions
            UNION ALL
            SELECT d.project_id, e.created_at
            FROM entities e JOIN chunks c ON c.id = e.chunk_id JOIN documents d ON d.id = c.document_id
            UNION ALL
            SELECT d.project_id, r.created_at
            FROM reviews r JOIN entities e ON e.id = r.entity_id
            JOIN chunks c ON c.id = e.chunk_id JOIN documents d ON d.id = c.document_id
        ), latest AS (
            SELECT project_id, max(created_at) AS updated_at FROM activity GROUP BY project_id
        )
        UPDATE projects SET updated_at = latest.updated_at FROM latest WHERE projects.id = latest.project_id
    """)
    op.alter_column("projects", "updated_at", nullable=False, server_default=sa.func.now())


def downgrade() -> None:
    op.drop_column("projects", "updated_at")
    op.drop_column("project_members", "starred")
    op.drop_column("projects", "archived_at")
