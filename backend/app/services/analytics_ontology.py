import re


ORGANIZATIONS = "Organization and Company"
TOP_LEVEL_CLASSES = (
    ORGANIZATIONS,
    "Fusion Device",
    "Fusion Technique",
    "Fusion Metric",
    "Fusion Materials, Fuels, and Isotopes",
    "Investment and Funding",
)


def _label_key(label: str) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", label.casefold()))


TOP_LEVEL_LABELS = {_label_key(label): label for label in TOP_LEVEL_CLASSES}
TOP_LEVEL_LABELS.update({
    "org": ORGANIZATIONS,
    "organization": ORGANIZATIONS,
    "organizations": ORGANIZATIONS,
    "organisation": ORGANIZATIONS,
    "organisations": ORGANIZATIONS,
    "organisation and company": ORGANIZATIONS,
    "company": ORGANIZATIONS,
    "companies": ORGANIZATIONS,
    "funding": "Investment and Funding",
    "fusion metrics": "Fusion Metric",
})

ORGANIZATION_SUBTYPES = {_label_key(label): label for label in (
    "Private Fusion Company",
    "National Laboratory / Research Lab",
    "Academic Institution",
    "Investor / Venture Capital",
    "Big Tech / Industry Partner",
    "Government / Policy / Funding / Regulatory Agency",
    "International Organization / Consortium",
    "Other / Unspecified Organization",
    "Industry Partner",
)}


def classify_label(label: str) -> tuple[str | None, str | None]:
    """Read flat ontology labels and the exported Parent [Subtype] form."""
    parent, separator, detail = label.partition("[")
    parent_key = _label_key(parent)
    top_level = TOP_LEVEL_LABELS.get(parent_key)
    if top_level == ORGANIZATIONS:
        subtype = detail.strip().removesuffix("]").strip() if separator else ""
        return top_level, ORGANIZATION_SUBTYPES.get(_label_key(subtype), subtype or "Unspecified")
    if top_level:
        return top_level, None
    if parent_key in ORGANIZATION_SUBTYPES:
        return ORGANIZATIONS, ORGANIZATION_SUBTYPES[parent_key]
    if parent_key.endswith((" company", " companies")):
        return ORGANIZATIONS, parent.strip()
    return None, None
