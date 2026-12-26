from io import BytesIO
from itertools import groupby
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Flowable, LongTable, Paragraph, SimpleDocTemplate, TableStyle

from app.schemas.analytics import ClassCountsOut, EntityCountsOut, ProjectAnalyticsOut
from app.schemas.metrics import MetricsOut
from app.services.analytics_charts import (
    CORRECT, INK, LINE, MUTED, TOTAL, UNIQUE, INCORRECT, UNREVIEWED,
    confidence_chart, confidence_range, count_bar, subtype_colors, subtype_pies,
)


# Keep margins clear of the running footer when tables continue on another page.
PAGE_MARGIN = 36
CONTENT_WIDTH = A4[0] - 2 * PAGE_MARGIN - 12
PANEL = colors.HexColor("#f0f4fa")
TITLE = ParagraphStyle("Analytics title", fontName="Helvetica-Bold", fontSize=22, leading=27,
                       textColor=INK, spaceAfter=5, keepWithNext=True)
PROJECT = ParagraphStyle("Analytics project", fontName="Helvetica-Bold", fontSize=14, leading=18,
                         textColor=INK, keepWithNext=True)
HEADING = ParagraphStyle("Analytics heading", fontName="Helvetica-Bold", fontSize=13, leading=17,
                         textColor=INK, spaceBefore=13, spaceAfter=4, keepWithNext=True)
BODY = ParagraphStyle("Analytics body", fontName="Helvetica", fontSize=9, leading=12, textColor=MUTED,
                      spaceAfter=4)
NOTE = ParagraphStyle("Analytics note", parent=BODY, keepWithNext=True)
CELL = ParagraphStyle("Analytics cell", parent=BODY, textColor=INK)
NUMBER = ParagraphStyle("Analytics number", parent=CELL, alignment=TA_RIGHT)
HEADER = ParagraphStyle("Analytics header", parent=CELL, fontName="Helvetica-Bold", textColor=MUTED)
HEADER_NUMBER = ParagraphStyle("Analytics numeric header", parent=HEADER, alignment=TA_RIGHT)
SCORE = ParagraphStyle("Analytics score", parent=PROJECT, fontSize=18, leading=22)

# This Android revision includes Hangul alongside Han and Kana. The PDF
# embeds only the glyphs used in the report.
_FONT_FILE = Path(__file__).resolve().parents[1] / "assets/fonts/DroidSansFallbackFull.ttf"
_FALLBACK = TTFont("AnalyticsFallback", str(_FONT_FILE))
pdfmetrics.registerFont(_FALLBACK)


def _human_text(value: str) -> str:
    fragments = []
    for fallback, characters in groupby(value, lambda char: ord(char) > 127 and ord(char) in _FALLBACK.face.charWidths):
        escaped = escape("".join(characters))
        fragments.append(f'<font name="AnalyticsFallback">{escaped}</font>' if fallback else escaped)
    return "".join(fragments)


def _paragraph(text: str, style: ParagraphStyle = BODY) -> Paragraph:
    return Paragraph(_human_text(text), style)


def _swatch(color: colors.Color) -> str:
    return f'<font color="{color.hexval()}" name="AnalyticsFallback">&#9632;</font>'


def _table(headers, rows, widths, text_columns=(0,)) -> LongTable:
    data = [[value if isinstance(value, Flowable) else _paragraph(value, HEADER if index in text_columns else HEADER_NUMBER)
             for index, value in enumerate(headers)]]
    data.extend([value if isinstance(value, Flowable) else
                 _paragraph(f"{value:,}" if isinstance(value, int) else value,
                            CELL if index in text_columns else NUMBER)
                 for index, value in enumerate(row)] for row in rows)
    table = LongTable(data, colWidths=[CONTENT_WIDTH * width for width in widths], repeatRows=1, hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), PANEL),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LINEBELOW", (0, 0), (-1, -1), 0.35, LINE),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    return table


def _summary(data: ProjectAnalyticsOut) -> LongTable:
    values = (sum(len(source.documents) for source in data.sources), data.totals.total_entities,
              data.totals.unique_entities, data.totals.normalized_unique_entities)
    return _table(("Documents", "Entity mentions", "Unique entities", "Unique normalized entities"),
                  [[_paragraph(f"{value:,}", SCORE) for value in values]],
                  (0.25, 0.25, 0.25, 0.25), text_columns=(0, 1, 2, 3))


def _entity_comparison(rows: list[ClassCountsOut], colors=None) -> LongTable:
    maximum = max(item.total_entities for item in rows)
    chart_width = CONTENT_WIDTH * 0.23 - 12
    values = []
    for index, item in enumerate(rows):
        label = item.label
        if colors is not None:
            label = Paragraph(f"{_swatch(colors[index])} {_human_text(label)}", CELL)
        values.append((label, count_bar(item.total_entities, maximum, chart_width, TOTAL),
                       count_bar(item.unique_entities, maximum, chart_width, UNIQUE)))
    return _table(("Subtype" if colors is not None else "Class", "Total mentions", "Unique entities"),
                  values, (0.54, 0.23, 0.23))


def _percentage(ratio: float | None) -> str:
    return "-" if ratio is None else f"{ratio:.1%}"


def _review_metrics(metrics: MetricsOut) -> list[Flowable]:
    scores = (_percentage(metrics.precision), f"{metrics.percent_reviewed:g}%",
              f"{metrics.reviewed_model_entities:,}", f"{metrics.tp:,}", f"{metrics.fp:,}")
    coverage = f"{metrics.reviewed_model_entities:,} of {metrics.total_model_entities:,} normalized entities"
    summary = _table(("Overall precision", "Review coverage", "Reviewed entities", "True positives", "False positives"),
                     [[_paragraph(value, SCORE) for value in scores], ("", coverage, "", "", "")],
                     (0.2,) * 5, text_columns=(0, 1, 2, 3, 4))
    rows = [(item.label, item.tp, item.fp, _percentage(item.precision),
             f"{item.reviewed_model_entities:,} / {item.total_model_entities:,}", f"{item.percent_reviewed:g}%")
            for item in metrics.class_metrics]
    classes = _table(("Class", "True positives", "False positives", "Precision", "Reviewed / Total", "Coverage"),
                     rows, (0.39, 0.12, 0.12, 0.11, 0.15, 0.11)) if rows else _paragraph("No normalized entities yet.")
    return [_paragraph("Project-wide summary", HEADING), summary,
            _paragraph("Project metrics by class", HEADING), classes]


def _confidence(data: ProjectAnalyticsOut) -> list[Flowable]:
    section = [_paragraph("Confidence vs. correctness", HEADING)]
    if not any(bucket.tp + bucket.fp + bucket.unreviewed for bucket in data.confidence):
        section.append(_paragraph("No mentions in the displayed confidence bands."))
    else:
        section.append(_paragraph("Correctness is the share of reviewed mentions marked TP.", NOTE))
        section.append(confidence_chart(data.confidence, CONTENT_WIDTH))
        legend = {
            label: Paragraph(f"{_swatch(color)} {label}", HEADER_NUMBER)
            for label, color in (("TP", CORRECT), ("FP", INCORRECT), ("Unreviewed", UNREVIEWED))
        }
        rows = []
        for bucket in data.confidence:
            reviewed = bucket.tp + bucket.fp
            rows.append((confidence_range(bucket), bucket.tp, bucket.fp, bucket.unreviewed,
                         _percentage(bucket.tp / reviewed if reviewed else None)))
        section.append(_table(("Confidence", legend["TP"], legend["FP"], legend["Unreviewed"], "Correctness"),
                              rows, (0.26, 0.13, 0.13, 0.22, 0.26)))
    if data.missing_confidence:
        section.append(_paragraph(f"Missing or invalid confidence scores: {data.missing_confidence:,}"))
    if data.below_range_confidence:
        section.append(_paragraph(f"Mentions with confidence below 1%: {data.below_range_confidence:,}"))
    return section


def _normalization_row(label: str, counts: EntityCountsOut) -> tuple:
    before, after = counts.unique_entities, counts.normalized_unique_entities
    difference = after - before
    change = "Same" if difference == 0 else f"{abs(difference):,} {'fewer' if difference < 0 else 'more'}"
    return label, before, after, change if counts.total_entities else "No entities"


def _normalization(data: ProjectAnalyticsOut) -> list[Flowable]:
    examples = _table(("Case 1 - Text stays the same", "Case 2 - Text changes"), [[
        Paragraph("entity_text: Original_Text<br/>normalized_entity_text: Original_Text<br/><br/>"
                  "1 to 1. No change in the unique count.", CELL),
        Paragraph("entity_text: Original_Text<br/>normalized_entity_text: Some_Normalized_Text<br/><br/>"
                  "1 to 1 for this mention alone. If another mention of Original_Text keeps its original name, "
                  "the count becomes 1 to 2.", CELL),
    ]], (0.5, 0.5), text_columns=(0, 1))
    project = _table(("Scope", "Before", "After", "Change"),
                     [_normalization_row("Project total", data.totals)], (0.54, 0.13, 0.13, 0.2))
    sections = [_paragraph("Normalization comparison", HEADING),
                _paragraph("Counts distinct original and normalized text within each uploaded class. "
                           "The project total adds the class counts.", NOTE),
                examples, _paragraph("Project total", HEADING), project,
                _paragraph("Before and after by class", HEADING)]
    classes = [item for item in data.classes if item.total_entities]
    if classes:
        maximum = max(max(item.unique_entities, item.normalized_unique_entities) for item in classes)
        chart_width = CONTENT_WIDTH * 0.23 - 12
        rows = [(item.label, count_bar(item.unique_entities, maximum, chart_width, TOTAL),
                 count_bar(item.normalized_unique_entities, maximum, chart_width, UNIQUE)) for item in classes]
        sections.append(_table(("Class", "Before", "After"), rows, (0.54, 0.23, 0.23)))
    else:
        sections.append(_paragraph("No entities to compare yet."))
    return sections


def _documents_table(data: ProjectAnalyticsOut) -> LongTable:
    rows = []
    group_style = []
    for source in data.sources:
        total = len(source.documents)
        group_row = len(rows) + 1  # Row zero holds the repeated column header.
        label = f"{source.source or 'Unspecified'} ({total:,} {'document' if total == 1 else 'documents'})"
        rows.append((_paragraph(label, HEADER), "", "", ""))
        group_style.extend([("SPAN", (0, group_row), (-1, group_row)),
                            ("BACKGROUND", (0, group_row), (-1, group_row), PANEL)])
        if source.documents:
            group_style.append(("NOSPLIT", (0, group_row), (-1, group_row + 1)))
        rows.extend((item.doc_id_external, item.cleaned_title or "-", item.total_entities,
                     f"{item.reviewed_groups:,} / {item.prediction_groups:,}") for item in source.documents)
    table = _table(("Document ID", "Title", "Mentions", "Reviewed / normalized"), rows,
                   (0.17, 0.48, 0.12, 0.23), text_columns=(0, 1))
    table.setStyle(TableStyle(group_style))
    return table


def _page_footer(canvas, document) -> None:
    canvas.setStrokeColor(LINE)
    canvas.line(PAGE_MARGIN, 29, A4[0] - PAGE_MARGIN, 29)
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(MUTED)
    canvas.drawString(PAGE_MARGIN, 17, "Project analytics")
    canvas.drawRightString(A4[0] - PAGE_MARGIN, 17, f"Page {document.page}")


def render_analytics_pdf(project: str, version: str, data: ProjectAnalyticsOut, filename: str) -> bytes:
    output = BytesIO()
    document = SimpleDocTemplate(output, pagesize=A4, title=filename.removesuffix(".pdf"),
                                 leftMargin=PAGE_MARGIN, rightMargin=PAGE_MARGIN, topMargin=PAGE_MARGIN,
                                 bottomMargin=PAGE_MARGIN)
    sections = [_paragraph("Project analytics", TITLE), _paragraph(project, PROJECT),
                _paragraph(version, NOTE), _summary(data)]
    sections.extend(_review_metrics(data.review_metrics))

    sections.append(_paragraph("Entities by class", HEADING))
    charted = sum(item.total_entities for item in data.top_level_classes)
    if charted:
        sections.append(_entity_comparison(data.top_level_classes))
    else:
        sections.append(_paragraph("No mentions in the six top-level classes yet."))
    if data.totals.total_entities > charted:
        sections.append(_paragraph(f"Mentions outside the six top-level classes: {data.totals.total_entities - charted:,}"))

    sections.append(_paragraph("Organization and company subtypes", HEADING))
    if data.organization_subtypes:
        palette = subtype_colors(len(data.organization_subtypes))
        sections.append(subtype_pies(data.organization_subtypes, palette, CONTENT_WIDTH))
        sections.append(_entity_comparison(data.organization_subtypes, palette))
    else:
        sections.append(_paragraph("No organization or company classes in this dataset."))

    sections.extend(_confidence(data))
    sections.extend(_normalization(data))

    sections.append(_paragraph("Documents by source", HEADING))
    if data.sources:
        sections.append(_documents_table(data))
    else:
        sections.append(_paragraph("No documents uploaded yet."))
    document.build(sections, onFirstPage=_page_footer, onLaterPages=_page_footer)
    return output.getvalue()
