from bisect import bisect_right
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from uuid import UUID

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from app.models.document import Chunk, Document, Entity, EntitySource
from app.models.review import Review, ReviewVerdict
from app.schemas.analytics import (
    ClassAnalyticsOut, ClassCountsOut, ConfidenceBinOut, DocumentAnalyticsOut, EntityCountsOut,
    ProjectAnalyticsOut, SourceAnalyticsOut,
)
from app.schemas.metrics import ClassMetricsOut, MetricsOut
from app.services.analytics_ontology import TOP_LEVEL_CLASSES, classify_label
from app.services.metrics import review_counts
from app.services.reviews import normalized_key


# Confidence is stored on a 0–1 scale. Each band includes its lower bound,
# and the last band also includes 100%.
CONFIDENCE_BOUNDARIES = (0.01, 0.80, 0.90, 0.95, 0.99, 1)
ANALYTICS_BATCH_SIZE = 1000


@dataclass
class _Inventory:
    total: int = 0
    raw: set[str] = field(default_factory=set)
    normalized: set[str] = field(default_factory=set)

    def merge(self, other: "_Inventory") -> None:
        self.total += other.total
        self.raw.update(other.raw)
        self.normalized.update(other.normalized)

    def counts(self) -> dict[str, int]:
        return dict(total_entities=self.total, unique_entities=len(self.raw),
                    normalized_unique_entities=len(self.normalized))


@dataclass
class _PredictionGroup:
    verdict: ReviewVerdict | None = None
    review_order: tuple[datetime, UUID] | None = None
    confidence: Counter[int] = field(default_factory=Counter)


def _project_rows(db: Session, project_id: UUID):
    entities = (
        select(Entity.id, Entity.text, Entity.normalized_text, Entity.label, Entity.source,
               Entity.confidence_score, Chunk.document_id)
        .join(Chunk, Entity.chunk_id == Chunk.id)
        .join(Document, Chunk.document_id == Document.id)
        .where(Document.project_id == project_id)
        .cte("project_entities")
    )
    # Rank undo rows too, so an earlier TP or FP stays cleared.
    latest = (
        select(Review.entity_id, Review.verdict, Review.created_at, Review.id,
               func.row_number().over(partition_by=Review.entity_id,
                                      order_by=(Review.created_at.desc(), Review.id.desc())).label("rank"))
        .join(entities, Review.entity_id == entities.c.id)
        .subquery()
    )
    statement = (
        select(Document.id.label("document_id"), Document.doc_id_external, Document.cleaned_title,
               Document.source.label("document_source"), entities.c.id.label("entity_id"), entities.c.text,
               entities.c.normalized_text, entities.c.label, entities.c.source, entities.c.confidence_score,
               latest.c.verdict, latest.c.created_at.label("reviewed_at"), latest.c.id.label("review_id"))
        .outerjoin(entities, entities.c.document_id == Document.id)
        .outerjoin(latest, and_(latest.c.entity_id == entities.c.id, latest.c.rank == 1))
        .where(Document.project_id == project_id)
    )
    return db.execute(statement.execution_options(yield_per=ANALYTICS_BATCH_SIZE))


def _class_result(label: str, inventory: _Inventory, verdicts: Counter, fn: int) -> ClassAnalyticsOut:
    tp, fp = verdicts[ReviewVerdict.TP], verdicts[ReviewVerdict.FP]
    # Older projects may have recorded misses. Without those, recall is unknown.
    return ClassAnalyticsOut(
        label=label, **inventory.counts(), tp=tp, fp=fp, fn=fn,
        precision=round(tp / (tp + fp), 4) if tp + fp else None,
        recall=round(tp / (tp + fn), 4) if fn else None,
        f1=round(2 * tp / (2 * tp + fp + fn), 4) if fn else None,
    )


def _ontology_breakdowns(classes: list[ClassAnalyticsOut], inventory: dict[str, _Inventory]):
    top_level_counts = defaultdict(_Inventory)
    top_level_verdicts = defaultdict(Counter)
    observed_misses = Counter()
    subtypes = defaultdict(_Inventory)
    for item in classes:
        parent, subtype = classify_label(item.label)
        if parent is None:
            continue
        counts = inventory[item.label]
        top_level_counts[parent].merge(counts)
        top_level_verdicts[parent].update({ReviewVerdict.TP: item.tp, ReviewVerdict.FP: item.fp})
        observed_misses[parent] += item.fn
        if subtype and counts.total:
            subtypes[subtype].merge(counts)

    top_level = [_class_result(label, top_level_counts[label], top_level_verdicts[label], observed_misses[label])
                 for label in TOP_LEVEL_CLASSES]
    organization_subtypes = [ClassCountsOut(label=label, **counts.counts()) for label, counts in
                             sorted(subtypes.items(), key=lambda item: (-item[1].total, item[0].casefold()))]
    return top_level, organization_subtypes


def get_project_analytics(db: Session, project_id: UUID) -> ProjectAnalyticsOut:
    documents: dict[UUID, DocumentAnalyticsOut] = {}
    by_source: dict[str | None, list[DocumentAnalyticsOut]] = defaultdict(list)
    inventory: dict[str, _Inventory] = defaultdict(_Inventory)
    predictions: dict[tuple[UUID, str, str], _PredictionGroup] = defaultdict(_PredictionGroup)
    missed: set[tuple[UUID, str, str]] = set()
    missing_confidence = 0
    below_range_confidence = 0

    for row in _project_rows(db, project_id):
        document = documents.get(row.document_id)
        if document is None:
            document = DocumentAnalyticsOut(doc_id_external=row.doc_id_external, cleaned_title=row.cleaned_title)
            documents[row.document_id] = document
            by_source[(row.document_source or "").strip() or None].append(document)
        if row.entity_id is None:
            continue

        label, normalized = normalized_key(row)
        key = (row.document_id, label, normalized)
        if row.source == EntitySource.HUMAN:
            if row.verdict == ReviewVerdict.FN:
                missed.add(key)
            continue

        document.total_entities += 1
        counts = inventory[label]
        counts.total += 1
        counts.raw.add(row.text.strip())
        counts.normalized.add(normalized)

        group = predictions[key]
        if row.verdict is not None:
            order = (row.reviewed_at, row.review_id)
            if group.review_order is None or order > group.review_order:
                group.verdict, group.review_order = row.verdict, order

        score = row.confidence_score
        if score is None or not 0 <= score <= 1:
            missing_confidence += 1
        elif score < CONFIDENCE_BOUNDARIES[0]:
            below_range_confidence += 1
        else:
            index = bisect_right(CONFIDENCE_BOUNDARIES, score, lo=1, hi=len(CONFIDENCE_BOUNDARIES) - 1) - 1
            group.confidence[index] += 1

    bins = [ConfidenceBinOut(lower=lower, upper=upper) for lower, upper in
            zip(CONFIDENCE_BOUNDARIES, CONFIDENCE_BOUNDARIES[1:])]
    class_verdicts = defaultdict(Counter)
    class_prediction_groups = Counter()
    for (document_id, label, _), group in predictions.items():
        document = documents[document_id]
        document.prediction_groups += 1
        class_prediction_groups[label] += 1
        if group.verdict in (ReviewVerdict.TP, ReviewVerdict.FP):
            document.reviewed_groups += 1
            class_verdicts[label][group.verdict] += 1
        for index, count in group.confidence.items():
            bucket = bins[index]
            if group.verdict == ReviewVerdict.TP:
                bucket.tp += count
            elif group.verdict == ReviewVerdict.FP:
                bucket.fp += count
            else:
                bucket.unreviewed += count

    false_negatives = Counter()
    for key in missed:
        prediction = predictions.get(key)
        if prediction is None or prediction.verdict != ReviewVerdict.TP:
            false_negatives[key[1]] += 1
    classes = [
        _class_result(label, inventory[label], class_verdicts[label], false_negatives[label])
        for label in sorted(inventory.keys() | false_negatives.keys(), key=lambda label: (label.casefold(), label))
    ]
    review_metrics = MetricsOut(
        **review_counts(sum(item.tp for item in classes), sum(item.fp for item in classes), len(predictions)),
        class_metrics=[ClassMetricsOut(label=item.label, **review_counts(item.tp, item.fp, class_prediction_groups[item.label]))
                       for item in classes if class_prediction_groups[item.label]],
    )
    top_level, organization_subtypes = _ontology_breakdowns(classes, inventory)
    return ProjectAnalyticsOut(
        totals=EntityCountsOut(
            total_entities=sum(item.total_entities for item in classes),
            unique_entities=sum(item.unique_entities for item in classes),
            normalized_unique_entities=sum(item.normalized_unique_entities for item in classes),
        ),
        review_metrics=review_metrics,
        classes=classes,
        top_level_classes=top_level,
        organization_subtypes=organization_subtypes,
        sources=[SourceAnalyticsOut(source=source, documents=sorted(rows, key=lambda row: row.doc_id_external))
                 for source, rows in sorted(by_source.items(), key=lambda pair: (pair[0] is None, (pair[0] or "").casefold()))],
        confidence=bins,
        missing_confidence=missing_confidence,
        below_range_confidence=below_range_confidence,
    )
