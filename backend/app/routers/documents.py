import uuid
from collections import Counter
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, UploadFile, File, status
from sqlalchemy import func
from sqlalchemy.orm import Session, selectinload
from app.db import get_db
from app.models.project import ProjectMember, ProjectRole
from app.models.document import Document, Chunk, Entity, EntitySource
from app.models.user import User
from app.schemas.document import UploadSummary, DocumentSummaryOut, DocumentDetailOut, ChunkOut, EntityOut, ChunkIn
from app.schemas.review import ReviewOut
from app.auth.dependencies import require_project_role
from app.services.ingestion import parse_dataset, align_chunks, validate_chunks, IngestionError
from app.services.reviews import get_latest_reviews_map
from app.services.project_activity import lock_active_project, touch_project
from app.services.locking import clear_inactive_project_locks, lock_manager, LockError
from app.services.metrics import get_project_document_coverage
from app.services.versioning import stage_version
from app.config import settings

router = APIRouter(prefix="/projects/{project_id}", tags=["documents"])
ANY_ROLE = [ProjectRole.OWNER, ProjectRole.REVIEWER, ProjectRole.VIEWER]


@router.post("/upload", response_model=UploadSummary, status_code=status.HTTP_201_CREATED)
def upload_dataset(
    project_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    replace: bool = False,
    _membership: ProjectMember = Depends(require_project_role([ProjectRole.OWNER])),
    db: Session = Depends(get_db),
):
    """Load a dataset, repair matching predictions, or replace it after saving a version."""
    raw = file.file.read(settings.MAX_UPLOAD_BYTES + 1)
    if len(raw) > settings.MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Upload exceeds the configured size limit")
    try:
        chunks = parse_dataset(raw, file.filename or "")
        chunks, entities_without_offsets = align_chunks(chunks)
        validate_chunks(chunks)
    except IngestionError as exc:
        raise HTTPException(status_code=422, detail={"errors": exc.errors}) from exc

    lock_active_project(db, project_id)
    existing_documents = (
        db.query(Document)
        .options(selectinload(Document.chunks).selectinload(Chunk.entities))
        .filter(Document.project_id == project_id)
        .all()
    )
    backup = None
    if existing_documents and replace:
        try:
            clear_inactive_project_locks(db, project_id)
        except LockError as exc:
            raise HTTPException(status_code=409, detail="Unlock all documents before changing the dataset") from exc
        backup = stage_version(db, project_id, _membership.user_id, "Before dataset change")
        for document in existing_documents:
            db.delete(document)
        db.flush()
    elif existing_documents:
        summary = _add_missing_entities(db, existing_documents, chunks, entities_without_offsets)
        if summary.entities_created or summary.entities_relocated:
            touch_project(db, project_id)
        db.commit()
        return summary

    doc_map: dict[str, Document] = {}
    entities_created = 0
    positions: dict[str, int] = {}
    for item in chunks:
        if item.document_id not in doc_map:
            document = Document(
                project_id=project_id, doc_id_external=item.document_id,
                source=item.source, cleaned_title=item.cleaned_title,
            )
            db.add(document)
            db.flush()
            doc_map[item.document_id] = document
        chunk = Chunk(
            document_id=doc_map[item.document_id].id,
            chunk_id_external=item.chunk_id, text=item.chunk_text,
            position=positions.get(item.document_id, 0),
        )
        positions[item.document_id] = chunk.position + 1
        db.add(chunk)
        db.flush()
        for prediction in item.entities:
            db.add(Entity(
                chunk_id=chunk.id, text=prediction.entity_text,
                normalized_text=prediction.entity_normalized_text,
                label=prediction.entity_class,
                start_char=prediction.start_char, end_char=prediction.end_char,
                confidence_score=prediction.entity_confidence_score,
            ))
            entities_created += 1
    touch_project(db, project_id)
    backup_id = backup.id if backup is not None else None
    db.commit()
    if replace:
        background_tasks.add_task(lock_manager.broadcast, project_id, {"type": "dataset_changed"})
    return UploadSummary(
        documents_created=len(doc_map), chunks_created=len(chunks),
        entities_created=entities_created, entities_without_offsets=entities_without_offsets,
        backup_version_id=backup_id,
    )


def _add_missing_entities(db: Session, documents: list[Document], chunks: list[ChunkIn], entities_without_offsets: int) -> UploadSummary:
    """Preserve reviews when the stored predictions match the uploaded arrays."""
    existing = {
        (document.doc_id_external, chunk.chunk_id_external): chunk
        for document in documents for chunk in document.chunks
    }
    uploaded = {(chunk.document_id, chunk.chunk_id) for chunk in chunks}
    if uploaded != set(existing):
        raise HTTPException(status_code=409, detail="This project has different documents or chunks. Create a new project for a different dataset.")
    repairs = []
    additions = []
    for item in chunks:
        stored = existing[(item.document_id, item.chunk_id)]
        if stored.text != item.chunk_text:
            raise HTTPException(status_code=409, detail=f"Chunk {item.chunk_id} differs from the existing dataset. No entities were added.")
        remaining = Counter(
            (entity.start_char, entity.end_char, entity.entity_text, entity.entity_class)
            for entity in item.entities
        )
        unmatched = []
        for entity in stored.entities:
            if entity.source != EntitySource.MODEL:
                continue
            key = (entity.start_char, entity.end_char, entity.text, entity.label)
            if remaining[key]:
                remaining[key] -= 1
            else:
                unmatched.append(entity)
        for entity in unmatched:
            replacement = next((prediction for prediction in item.entities
                                if prediction.entity_text == entity.text
                                and prediction.entity_class == entity.label
                                and remaining[(prediction.start_char, prediction.end_char,
                                               prediction.entity_text, prediction.entity_class)]), None)
            if replacement is None:
                raise HTTPException(status_code=409, detail=(
                    "This project contains predictions that differ from the uploaded entities array. "
                    "Create a new project for the exact dataset; existing reviews remain in this project."
                ))
            key = (replacement.start_char, replacement.end_char,
                   replacement.entity_text, replacement.entity_class)
            remaining[key] -= 1
            repairs.append((entity, replacement))
        for prediction in item.entities:
            key = (prediction.start_char, prediction.end_char, prediction.entity_text, prediction.entity_class)
            if remaining[key]:
                additions.append((stored, prediction))
                remaining[key] -= 1

    for entity, prediction in repairs:
        entity.start_char, entity.end_char = prediction.start_char, prediction.end_char
        entity.normalized_text = prediction.entity_normalized_text
    for stored, prediction in additions:
        db.add(Entity(
            chunk_id=stored.id, text=prediction.entity_text,
            normalized_text=prediction.entity_normalized_text,
            label=prediction.entity_class,
            start_char=prediction.start_char, end_char=prediction.end_char,
            confidence_score=prediction.entity_confidence_score,
        ))
    return UploadSummary(
        documents_created=0, chunks_created=0, entities_created=len(additions),
        entities_relocated=len(repairs), entities_without_offsets=entities_without_offsets,
    )


@router.get("/documents", response_model=list[DocumentSummaryOut])
def list_documents(
    project_id: uuid.UUID,
    _membership: ProjectMember = Depends(require_project_role(ANY_ROLE)),
    db: Session = Depends(get_db),
):
    documents = (db.query(Document, func.count(Chunk.id))
                 .outerjoin(Chunk, Chunk.document_id == Document.id)
                 .filter(Document.project_id == project_id).group_by(Document.id)
                 .order_by(Document.created_at, Document.id).all())
    coverage = get_project_document_coverage(db, project_id)
    summaries = []
    for d, chunk_count in documents:
        counts = coverage.get(d.id, {})
        summaries.append(DocumentSummaryOut(
            id=d.id, doc_id_external=d.doc_id_external,
            chunk_count=chunk_count,
            total_model_entities=counts.get("total_model_entities", 0),
            reviewed_model_entities=counts.get("reviewed_model_entities", 0),
            source=d.source, cleaned_title=d.cleaned_title,
        ))
    return summaries


@router.get("/documents/{doc_id_external}", response_model=DocumentDetailOut)
def get_document(
    project_id: uuid.UUID,
    doc_id_external: str,
    _membership: ProjectMember = Depends(require_project_role(ANY_ROLE)),
    db: Session = Depends(get_db),
):
    document = (
        db.query(Document)
        .options(selectinload(Document.chunks).selectinload(Chunk.entities))
        .filter(Document.project_id == project_id, Document.doc_id_external == doc_id_external)
        .first()
    )
    if document is None:
        raise HTTPException(status_code=404, detail="Document not found")
    all_entity_ids = [e.id for chunk in document.chunks for e in chunk.entities]
    latest_reviews = get_latest_reviews_map(db, all_entity_ids)
    reviewer_ids = {r.reviewer_id for r in latest_reviews.values()}
    reviewer_names = {u.id: u.name for u in db.query(User).filter(User.id.in_(reviewer_ids)).all()} if reviewer_ids else {}
    chunks_out = []
    for chunk in sorted(document.chunks, key=lambda item: (item.position, item.chunk_id_external)):
        entities_out = []
        for entity in chunk.entities:
            review = latest_reviews.get(entity.id)
            review_out = ReviewOut(
                id=review.id, verdict=review.verdict, reviewer_id=review.reviewer_id,
                reviewer_name=reviewer_names.get(review.reviewer_id, "Unknown"),
                note=review.note, created_at=review.created_at,
            ) if review is not None else None
            entities_out.append(EntityOut(
                id=entity.id, text=entity.text,
                normalized_text=entity.normalized_text or entity.text, label=entity.label,
                start_char=entity.start_char, end_char=entity.end_char,
                confidence_score=entity.confidence_score, source=entity.source,
                current_review=review_out,
            ))
        chunks_out.append(ChunkOut(
            id=chunk.id, chunk_id_external=chunk.chunk_id_external,
            text=chunk.text, entities=entities_out,
        ))
    return DocumentDetailOut(
        id=document.id, doc_id_external=document.doc_id_external,
        source=document.source, cleaned_title=document.cleaned_title,
        chunks=chunks_out,
    )
