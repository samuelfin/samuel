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


def match_figures(
    pages: list[dict[str, object]],
    line_items: list[LineItemSpec],
    *,
    max_matches_per_item: int = 1,
) -> list[ExtractedFigure]:
    """Match line items against page text using label proximity heuristics."""
    if not pages or not line_items:
        return []

    normalised_specs = [
        (_normalise_label(spec.label), spec) for spec in line_items
    ]

    results: list[ExtractedFigure] = []
    seen_items: set[str] = set()

    for page_data in pages:
        page_num = int(page_data.get("page", 0))
        text = str(page_data.get("text", ""))
        if not text.strip():
            continue

        lines = text.split("\n")
        for line in lines:
            line_lower = line.lower().strip()
            if not line_lower:
                continue

            for norm_label, spec in normalised_specs:
                if spec.line_item in seen_items:
                    continue

                if norm_label not in line_lower:
                    continue

                numbers = _NUMBER_RE.findall(line)
                if not numbers:
                    continue

                raw_value = numbers[-1].strip()
                parsed = _parse_number(raw_value)
                if parsed is None:
                    continue

                label_pos = line_lower.index(norm_label)
                distance = abs(line.index(raw_value) - label_pos) if raw_value in line else len(line)
                confidence = max(0.3, min(0.9, 1.0 - distance / max(len(line), 1)))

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
