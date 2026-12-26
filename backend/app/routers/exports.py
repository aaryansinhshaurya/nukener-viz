"""Portable, deterministic exports of model predictions and their reviews."""

import csv
import io
import json
import re
import unicodedata
import uuid
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.auth.dependencies import require_project_role
from app.db import get_db
from app.models.document import Document, Chunk, Entity, EntitySource
from app.models.project import Project, ProjectMember, ProjectRole
from app.models.user import User
from app.services.analytics import get_project_analytics
from app.services.analytics_pdf import render_analytics_pdf
from app.services.reviews import get_latest_reviews_map
from app.services.versioning import matching_version_label

router = APIRouter(prefix="/projects/{project_id}", tags=["exports"])
ANY_ROLE = [ProjectRole.OWNER, ProjectRole.REVIEWER, ProjectRole.VIEWER]
FIELDS = ["document_id", "source", "cleaned_title", "chunk_id", "chunk_text",
          "entity_text", "entity_normalized_text", "entity_class", "entity_confidence_score", "start_char", "end_char",
          "verdict", "reviewer", "review_note"]


def _filename_part(text: str, fallback: str) -> str:
    # Keep the entire filename within common 255-byte filename limits.
    safe = re.sub(r"[^\w.-]+", "_", text).encode("utf-8")[:96].decode("utf-8", errors="ignore")
    return safe.strip("_.-") or fallback


@router.get("/analytics/export", response_class=Response, responses={200: {"content": {"application/pdf": {}}}})
def export_analytics(project_id: uuid.UUID,
                     _membership: ProjectMember = Depends(require_project_role(ANY_ROLE)),
                     db: Session = Depends(get_db)):
    project = db.get(Project, project_id)
    if project is None or project.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Project not found")
    name, updated_at = project.name, project.updated_at
    analytics = get_project_analytics(db, project_id)
    label = matching_version_label(db, project_id)
    if label and db.scalar(select(Project.updated_at).where(Project.id == project_id)) != updated_at:
        label = None
    db.rollback()

    project_part = _filename_part(name, "project")
    version_part = _filename_part(label or "current", "current")
    filename = f"{project_part}_analytics_{version_part}.pdf"
    ascii_name = unicodedata.normalize("NFKD", filename).encode("ascii", errors="ignore").decode("ascii")
    disposition = f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(filename, safe='')}"
    return Response(render_analytics_pdf(name, label or "Current workspace", analytics, filename),
                    media_type="application/pdf", headers={"Content-Disposition": disposition})


@router.get("/export")
def export_reviews(project_id: uuid.UUID, format: str = "csv",
                   _membership: ProjectMember = Depends(require_project_role(ANY_ROLE)),
                   db: Session = Depends(get_db)):
    if format not in {"csv", "json"}:
        raise HTTPException(status_code=422, detail="format must be csv or json")

    documents = (db.query(Document)
                 .options(selectinload(Document.chunks).selectinload(Chunk.entities))
                 .filter(Document.project_id == project_id)
                 .order_by(Document.doc_id_external).all())
    entity_ids = [e.id for d in documents for s in d.chunks for e in s.entities
                  if e.source == EntitySource.MODEL]
    latest = get_latest_reviews_map(db, entity_ids)
    names = {u.id: u.name for u in db.query(User).filter(
        User.id.in_({r.reviewer_id for r in latest.values()})).all()} if latest else {}

    rows = []
    for doc in documents:
        for chunk in sorted(doc.chunks, key=lambda s: (s.position, s.chunk_id_external)):
            for entity in sorted(chunk.entities, key=lambda e: (
                e.start_char if e.start_char is not None else float("inf"),
                e.end_char if e.end_char is not None else float("inf"),
            )):
                if entity.source != EntitySource.MODEL:
                    continue
                review = latest.get(entity.id)
                rows.append({
                    "document_id": doc.doc_id_external,
                    "source": doc.source, "cleaned_title": doc.cleaned_title,
                    "chunk_id": chunk.chunk_id_external, "chunk_text": chunk.text,
                    "entity_text": entity.text, "entity_normalized_text": entity.normalized_text or entity.text,
                    "entity_class": entity.label,
                    "entity_confidence_score": entity.confidence_score,
                    "start_char": entity.start_char, "end_char": entity.end_char,
                    "verdict": review.verdict.value if review else None,
                    "reviewer": names.get(review.reviewer_id) if review else None,
                    "review_note": review.note if review else None,
                })

    if format == "json":
        content = json.dumps(rows, ensure_ascii=False, indent=2)
        media_type = "application/json"
    else:
        buffer = io.StringIO()
        writer = csv.DictWriter(buffer, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)
        content = buffer.getvalue()
        media_type = "text/csv"
    return Response(content=content, media_type=media_type,
                    headers={"Content-Disposition": f'attachment; filename="ner-reviews-{project_id}.{format}"'})
