from pydantic import BaseModel

from app.schemas.metrics import MetricsOut


class EntityCountsOut(BaseModel):
    total_entities: int
    unique_entities: int
    normalized_unique_entities: int


class ClassCountsOut(EntityCountsOut):
    label: str


class ClassAnalyticsOut(ClassCountsOut):
    tp: int
    fp: int
    fn: int
    precision: float | None
    recall: float | None
    f1: float | None


class ConfidenceBinOut(BaseModel):
    lower: float
    upper: float
    tp: int = 0
    fp: int = 0
    unreviewed: int = 0


class DocumentAnalyticsOut(BaseModel):
    doc_id_external: str
    cleaned_title: str | None
    total_entities: int = 0
    prediction_groups: int = 0
    reviewed_groups: int = 0


class SourceAnalyticsOut(BaseModel):
    source: str | None
    documents: list[DocumentAnalyticsOut]


class ProjectAnalyticsOut(BaseModel):
    totals: EntityCountsOut
    review_metrics: MetricsOut
    classes: list[ClassAnalyticsOut]
    top_level_classes: list[ClassAnalyticsOut]
    organization_subtypes: list[ClassCountsOut]
    sources: list[SourceAnalyticsOut]
    confidence: list[ConfidenceBinOut]
    missing_confidence: int
    below_range_confidence: int = 0
