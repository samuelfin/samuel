from __future__ import annotations

from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

from .http import fetch

_DOCUMENT_TYPES = {
    "application/pdf": "application/pdf",
    "text/csv": "text/csv",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-excel": "application/vnd.ms-excel",
}


class _Links(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.links: list[tuple[str, str]] = []
        self._href: str | None = None
        self._text: list[str] = []
        self.title: list[str] = []
        self.in_title = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attrs_dict = dict(attrs)
        if tag.lower() == "title":
            self.in_title = True
        if tag.lower() == "a":
            self._href = attrs_dict.get("href")
            self._text = []

    def handle_data(self, data: str) -> None:
        if self.in_title:
            self.title.append(data)
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "title":
            self.in_title = False
        if tag.lower() == "a" and self._href is not None:
            self.links.append((self._href, " ".join(" ".join(self._text).split())))
            self._href = None
            self._text = []


def discover_documents(root_url: str, allowed_hosts: frozenset[str], *, max_pages: int = 8,
                       max_bytes: int = 52_428_800, max_documents: int = 25,
                       max_total_bytes: int = 104_857_600) -> list[tuple[str, str, bytes, str]]:
    """Read fixed, operator-configured roots and follow same-allowlist document links only."""
    roots = [root_url]
    seen: set[str] = set()
    documents: list[tuple[str, str, bytes, str]] = []
    total_bytes = 0
    pages_read = 0
    while roots and pages_read < max_pages:
        page_url = roots.pop(0)
        if page_url in seen:
            continue
        seen.add(page_url)
        response = fetch(page_url, allowed_hosts, max_bytes=max_bytes)
        pages_read += 1
        if response.content_type in _DOCUMENT_TYPES and _valid_document(response.body, response.content_type):
            if len(documents) >= max_documents or total_bytes + len(response.body) > max_total_bytes:
                return documents
            documents.append((response.url, urlsplit(response.url).path.rsplit("/", 1)[-1],
                              response.body, response.content_type))
            total_bytes += len(response.body)
            continue
        if response.content_type not in ("text/html", "application/xhtml+xml"):
            continue
        parser = _Links()
        parser.feed(response.body.decode("utf-8", errors="replace"))
        for href, label in parser.links:
            absolute = urljoin(response.url, href)
            parts = urlsplit(absolute)
            if parts.scheme != "https" or not parts.hostname:
                continue
            link_host = parts.hostname.lower().rstrip(".")
            if not any(link_host == host or link_host.endswith("." + host) for host in allowed_hosts):
                continue
            path = parts.path.lower()
            expected_mime = next((mime for suffix, mime in (
                (".pdf", "application/pdf"), (".csv", "text/csv"),
                (".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
                (".xls", "application/vnd.ms-excel")) if path.endswith(suffix)), None)
            if expected_mime:
                if absolute in seen:
                    continue
                seen.add(absolute)
                doc = fetch(absolute, allowed_hosts, max_bytes=max_bytes)
                mime = _DOCUMENT_TYPES.get(doc.content_type, expected_mime)
                if _valid_document(doc.body, mime):
                    if len(documents) >= max_documents or total_bytes + len(doc.body) > max_total_bytes:
                        return documents
                    documents.append((doc.url, label or path.rsplit("/", 1)[-1], doc.body, mime))
                    total_bytes += len(doc.body)
            elif absolute not in seen:
                roots.append(absolute)
    return documents


def _valid_document(body: bytes, mime: str) -> bool:
    if not body:
        return False
    if mime == "application/pdf":
        return body.startswith(b"%PDF-")
    if mime in ("application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"):
        return body.startswith(b"PK\x03\x04") or body.startswith(b"\xd0\xcf\x11\xe0")
    return b"\x00" not in body[:4096]
