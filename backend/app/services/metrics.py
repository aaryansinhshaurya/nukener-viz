import uuid
from collections import defaultdict
from dataclasses import dataclass
from typing import Optional
from sqlalchemy.orm import Session
from app.models.document import Document, Chunk, Entity, EntitySource
from app.models.review import ReviewVerdict
from app.services.reviews import get_latest_reviews_map, normalized_key


@dataclass
class ClassMetricsResult:
    label: str
    tp: int
    fp: int
    total_model_entities: int
    reviewed_model_entities: int
    percent_reviewed: float
    precision: Optional[float]


@dataclass
class MetricsResult:
    tp: int
    fp: int
    total_model_entities: int
    reviewed_model_entities: int
    percent_reviewed: float
    precision: Optional[float]
    class_metrics: list[ClassMetricsResult]


@dataclass
class _Unit:
    """One normalized entity within one document (its mentions merged)."""
    label: str
    review: Optional[object]


def _to_units(rows: list[tuple[Entity, uuid.UUID]], latest_reviews: dict) -> dict[tuple[uuid.UUID, str, str], _Unit]:
    """Merge mentions sharing (document, class, normalized text); latest review wins."""
    units: dict[tuple, _Unit] = {}
    for entity, document_id in rows:
        if entity.source != EntitySource.MODEL:
            continue
        review = latest_reviews.get(entity.id)
        unit = units.setdefault((document_id, *normalized_key(entity)), _Unit(entity.label, None))
        if review is not None and (unit.review is None
                                   or (review.created_at, review.id) > (unit.review.created_at, unit.review.id)):
            unit.review = review
    return units


def review_counts(tp: int, fp: int, total_model: int) -> dict:
    """Return precision and coverage for a set of normalized predictions."""
    reviewed_model = tp + fp

    return {
        "tp": tp,
        "fp": fp,
        "total_model_entities": total_model,
        "reviewed_model_entities": reviewed_model,
        "percent_reviewed": (
            100.0 if total_model == 0
            else round(100.0 * reviewed_model / total_model, 2)
        ),
        "precision": round(tp / reviewed_model, 4) if reviewed_model > 0 else None,
    }


def _compute_counts(entities: list[_Unit]) -> dict:
    tp = sum(1 for u in entities if u.review is not None and u.review.verdict == ReviewVerdict.TP)
    fp = sum(1 for u in entities if u.review is not None and u.review.verdict == ReviewVerdict.FP)
    return review_counts(tp, fp, len(entities))


def _compute_metrics_for_units(model_entities: list[_Unit]) -> MetricsResult:
    """Compute overall and per-class metrics on normalized entities."""
    entities_by_label = defaultdict(list)
    for entity in model_entities:
        entities_by_label[entity.label].append(entity)

    class_metrics = [
        ClassMetricsResult(label=label, **_compute_counts(class_entities))
        for label, class_entities in sorted(
            entities_by_label.items(), key=lambda item: item[0].casefold()
        )
    ]

    return MetricsResult(
        **_compute_counts(model_entities),
        class_metrics=class_metrics,
    )


def get_document_metrics(db: Session, document_id: uuid.UUID) -> MetricsResult:
    rows = (
        db.query(Entity, Chunk.document_id)
        .join(Chunk, Entity.chunk_id == Chunk.id)
        .filter(Chunk.document_id == document_id)
        .all()
    )
    latest_reviews = get_latest_reviews_map(db, [e.id for e, _ in rows])
    return _compute_metrics_for_units(list(_to_units(rows, latest_reviews).values()))


def _project_units(db: Session, project_id: uuid.UUID) -> dict[tuple[uuid.UUID, str, str], _Unit]:
    rows = (
        db.query(Entity, Chunk.document_id)
        .join(Chunk, Entity.chunk_id == Chunk.id)
        .join(Document, Chunk.document_id == Document.id)
        .filter(Document.project_id == project_id, Entity.source == EntitySource.MODEL)
        .all()
    )
    latest_reviews = get_latest_reviews_map(db, [e.id for e, _ in rows])
    return _to_units(rows, latest_reviews)


def get_project_document_coverage(db: Session, project_id: uuid.UUID) -> dict[uuid.UUID, dict]:
    by_document = defaultdict(list)
    for (document_id, _, _), unit in _project_units(db, project_id).items():
        by_document[document_id].append(unit)
    return {document_id: _compute_counts(units) for document_id, units in by_document.items()}


def get_project_metrics(db: Session, project_id: uuid.UUID) -> MetricsResult:
    return _compute_metrics_for_units(list(_project_units(db, project_id).values()))
