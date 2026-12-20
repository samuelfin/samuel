"""Sector-aware figure extraction from PDF text.

Takes extracted pages (from extract_document) and a list of line items
from a sector's statement template, then matches figures using regex
heuristics. Returns suggestions in the format record_figure_suggestions
expects. No AI dependency — LLM variant deferred to a later stage.
"""

from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class LineItemSpec:
    line_item: str
    label: str


@dataclass(frozen=True)
class ExtractedFigure:
    line_item: str
    value_reported: float
    source_page: int
    raw_label: str
    raw_value: str
    confidence: float


def _normalise_label(label: str) -> str:
    return re.sub(r"[_\s]+", " ", label).strip().lower()


_NUMBER_RE = re.compile(
    r"[\(\-]?\s*[\d,]+(?:\.\d+)?\s*\)?",
)


def _parse_number(raw: str) -> float | None:
    cleaned = raw.replace(",", "").replace(" ", "").strip()
    negative = cleaned.startswith("(") and cleaned.endswith(")")
    cleaned = cleaned.strip("()")
    cleaned = cleaned.strip()
    if not cleaned:
        return None
    try:
        value = float(cleaned)
        return -value if negative else value
    except ValueError:
        return None


# A line may open with a note or list number ("12", "3.", "(a)") before its label.
_LEADING_REF_RE = r"^\s*(?:\(?[0-9a-z]{1,3}[.)]\s+|\d{1,3}\s+)?"

# A bare four-digit year such as 2025 is a date, not a figure.
_YEAR_RE = re.compile(r"^(19|20)\d{2}$")

# A note reference is a small whole number with no separators, such as "5".
_NOTE_RE = re.compile(r"^\d{1,3}$")


def _label_pattern(norm_label: str) -> re.Pattern[str]:
    """The label at the start of the line, as whole words, with flexible spacing."""
    words = [re.escape(word) for word in norm_label.split()]
    return re.compile(_LEADING_REF_RE + r"\s+".join(words) + r"(?![a-z0-9])")


_MONTHS = r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
# "31 December 2025", "December 31, 2025", "31/12/2025", "2025-12-31": dates, not figures.
_DATE_RE = re.compile(
    rf"\b\d{{1,2}}(?:st|nd|rd|th)?\s+{_MONTHS}\b(?:,?\s+\d{{4}})?"
    rf"|\b{_MONTHS}\s+\d{{1,2}}(?:st|nd|rd|th)?\b(?:,?\s+\d{{4}})?"
    r"|\b\d{1,4}[/-]\d{1,2}[/-]\d{1,4}\b"
)


def _figure_tokens(rest: str) -> list[str]:
    """Numbers after the label, without dates, years and empty matches."""
    tokens = [token.strip() for token in _NUMBER_RE.findall(_DATE_RE.sub(" ", rest))]
    return [token for token in tokens
            if any(ch.isdigit() for ch in token) and not _YEAR_RE.match(token.strip("()- "))]


def _current_period_token(tokens: list[str]) -> str | None:
    """Statements print note, current period, prior period: take the current one.

    With three or more numbers the first small whole number is a note reference.
    With two, they are the current and prior periods. With one, it is the value.
    """
    if not tokens:
        return None
    if len(tokens) >= 3 and _NOTE_RE.match(tokens[0]):
        return tokens[1]
    return tokens[0]


def match_figures(
    pages: list[dict[str, object]],
    line_items: list[LineItemSpec],
) -> list[ExtractedFigure]:
    """Match line items against page text.

    A line matches a line item only when it starts with that item's label
    (after an optional note number), so "Cost of revenue" never matches
    "Revenue" and "Net interest income" never matches "Interest income".
    Longer labels are tried first. The value is the current-period column.
    """
    if not pages or not line_items:
        return []

    specs = sorted(
        ((_label_pattern(_normalise_label(spec.label)), spec) for spec in line_items),
        key=lambda pair: len(pair[1].label),
        reverse=True,
    )

    results: list[ExtractedFigure] = []
    seen_items: set[str] = set()

    for page_data in pages:
        page_num = int(page_data.get("page", 0))
        text = str(page_data.get("text", ""))
        if not text.strip():
            continue

        for line in text.split("\n"):
            line_lower = re.sub(r"[_\t ]+", " ", line.lower())
            if not line_lower.strip():
                continue

            for pattern, spec in specs:
                if spec.line_item in seen_items:
                    continue
                match = pattern.match(line_lower)
                if not match:
                    continue

                rest = line_lower[match.end():]
                raw_value = _current_period_token(_figure_tokens(rest))
                if raw_value is None:
                    continue
                parsed = _parse_number(raw_value)
                if parsed is None:
                    continue

                distance = max(rest.find(raw_value), 0)
                confidence = max(0.3, min(0.9, 1.0 - distance / max(len(line_lower), 1)))

                results.append(ExtractedFigure(
                    line_item=spec.line_item,
                    value_reported=parsed,
                    source_page=page_num,
                    raw_label=line.strip()[:200],
                    raw_value=raw_value,
                    confidence=round(confidence, 2),
                ))
                seen_items.add(spec.line_item)
                break

    return results


def figures_to_suggestions(figures: list[ExtractedFigure]) -> list[dict[str, object]]:
    """Convert extracted figures to the JSON format record_figure_suggestions expects."""
    return [
        {
            "line_item": f.line_item,
            "value_reported": f.value_reported,
            "source_page": f.source_page,
            "raw_label": f.raw_label,
            "raw_value": f.raw_value,
            "confidence": f.confidence,
        }
        for f in figures
    ]


def extract_sector_figures(
    pages: list[dict[str, object]],
    line_items: list[LineItemSpec],
    document_has_approved_tag: bool,
) -> list[dict[str, object]]:
    """Top-level entry point: extract figures from pages for a sector template.

    Refuses to run if the document does not have an approved sector tag.
    Returns suggestions in record_figure_suggestions JSON format.
    """
    if not document_has_approved_tag:
        raise ValueError("Document must have an approved sector tag before figure extraction")

    figures = match_figures(pages, line_items)
    return figures_to_suggestions(figures)
