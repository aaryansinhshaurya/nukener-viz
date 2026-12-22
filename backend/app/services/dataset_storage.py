import uuid

from sqlalchemy.orm import Session

from app.models.document import Chunk, Document, Entity
from app.schemas.document import ChunkIn, UploadSummary


def stage_dataset(
    db: Session,
    project_id: uuid.UUID,
    chunks: list[ChunkIn],
    entities_without_offsets: int,
) -> UploadSummary:
    """Insert a prepared dataset into an empty project within the caller's transaction."""
    doc_map: dict[str, Document] = {}
    positions: dict[str, int] = {}
    entities_created = 0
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

    return UploadSummary(
        documents_created=len(doc_map), chunks_created=len(chunks),
        entities_created=entities_created, entities_without_offsets=entities_without_offsets,
    )
