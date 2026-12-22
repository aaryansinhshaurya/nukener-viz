import uuid
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models.project import Project


def lock_active_project(db: Session, project_id: uuid.UUID) -> None:
    """Serialize dataset writes with review and document lock changes."""
    project = (db.query(Project.id).filter(Project.id == project_id, Project.deleted_at.is_(None))
               .with_for_update().first())
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")


def touch_project(db: Session, project_id: uuid.UUID) -> None:
    """Record a content change in the caller's transaction."""
    now = datetime.now(timezone.utc)
    db.execute(update(Project).where(Project.id == project_id, Project.updated_at < now)
               .values(updated_at=now))
