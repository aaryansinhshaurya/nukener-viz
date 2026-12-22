import uuid
from sqlalchemy.orm import Session
from app.models.review import Review


def normalized_key(entity) -> tuple[str, str]:
    """Annotation unit: mentions of one class sharing a normalized text are one entity."""
    return entity.label, (entity.normalized_text or entity.text).strip().casefold()


def get_latest_reviews_map(db: Session, entity_ids: list[uuid.UUID]) -> dict[uuid.UUID, Review]:
    """Reviews are append-only, so the 'current' verdict for an entity is
    just its most recent row. An undo row clears the current review while
    retaining previous verdicts in history."""
    if not entity_ids:
        return {}

    reviews = (
        db.query(Review)
        .filter(Review.entity_id.in_(entity_ids))
        .order_by(Review.created_at.desc(), Review.id.desc())
        .all()
    )

    latest: dict[uuid.UUID, Review] = {}
    for r in reviews:
        if r.entity_id not in latest:  # first time we see it = most recent, since ordered desc
            latest[r.entity_id] = r
    return {entity_id: review for entity_id, review in latest.items() if review.verdict is not None}
