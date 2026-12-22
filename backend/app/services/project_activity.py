import uuid
from datetime import datetime, timezone

from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models.project import Project


def touch_project(db: Session, project_id: uuid.UUID) -> None:
    """Record a content change in the caller's transaction."""
    now = datetime.now(timezone.utc)
    db.execute(update(Project).where(Project.id == project_id, Project.updated_at < now)
               .values(updated_at=now))
