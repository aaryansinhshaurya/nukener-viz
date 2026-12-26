from colorsys import hls_to_rgb

from reportlab.graphics.shapes import Circle, Drawing, Rect, String, Wedge
from reportlab.lib import colors

from app.schemas.analytics import ClassCountsOut, ConfidenceBinOut


INK = colors.HexColor("#202329")
MUTED = colors.HexColor("#606772")
LINE = colors.HexColor("#dce2ec")
TOTAL = colors.HexColor("#1676cb")
UNIQUE = colors.HexColor("#7753c0")
CORRECT = colors.HexColor("#148451")
INCORRECT = colors.HexColor("#d34858")
UNREVIEWED = colors.HexColor("#778498")


def count_bar(value: int, maximum: int, width: float, color: colors.Color) -> Drawing:
    drawing = Drawing(width, 11)
    label = f"{value:,}"
    track = width - max(24, len(label) * 5 + 6)
    drawing.add(Rect(0, 3, track, 4, fillColor=LINE, strokeColor=None))
    if value:
        drawing.add(Rect(0, 3, track * value / maximum, 4, fillColor=color, strokeColor=None))
    drawing.add(String(width, 1, label, textAnchor="end", fontName="Helvetica", fontSize=9, fillColor=INK))
    return drawing


def subtype_colors(count: int) -> list[colors.Color]:
    return [colors.Color(*hls_to_rgb(((213 + index * 137.5) % 360) / 360, 0.51, 0.60))
            for index in range(count)]


def subtype_pies(subtypes: list[ClassCountsOut], palette: list[colors.Color], width: float) -> Drawing:
    drawing = Drawing(width, 105)
    for x, title, values in (
        (width * 0.3, "Total mentions", [item.total_entities for item in subtypes]),
        (width * 0.7, "Unique entities", [item.unique_entities for item in subtypes]),
    ):
        total = sum(values)
        angle = 90.0
        for value, color in zip(values, palette):
            if value:
                end = angle + 360 * value / total
                drawing.add(Wedge(x, 51, 37, angle, end, fillColor=color, strokeColor=None))
                angle = end
        drawing.add(Circle(x, 51, 24, fillColor=colors.white, strokeColor=None))
        drawing.add(String(x, 46, f"{total:,}", textAnchor="middle", fontName="Helvetica-Bold",
                           fontSize=14, fillColor=INK))
        drawing.add(String(x, 96, title, textAnchor="middle", fontName="Helvetica", fontSize=10, fillColor=MUTED))
    return drawing


def confidence_range(bucket: ConfidenceBinOut) -> str:
    return f"{bucket.lower:.0%} - {bucket.upper:.0%}"


def confidence_chart(bins: list[ConfidenceBinOut], width: float) -> Drawing:
    drawing = Drawing(width, 105)
    max_mentions = max(bucket.tp + bucket.fp + bucket.unreviewed for bucket in bins)
    column_width = width / len(bins)
    drawing.add(Rect(0, 17, width, 0.6, fillColor=LINE, strokeColor=None))
    for index, bucket in enumerate(bins):
        x = (index + 0.5) * column_width
        y = 18
        for value, color in ((bucket.tp, CORRECT), (bucket.fp, INCORRECT), (bucket.unreviewed, UNREVIEWED)):
            height = 77 * value / max_mentions
            if height:
                drawing.add(Rect(x - 14, y, 28, height, fillColor=color, strokeColor=None))
            y += height
        drawing.add(String(x, 4, confidence_range(bucket), textAnchor="middle", fontName="Helvetica", fontSize=8, fillColor=MUTED))
    return drawing
