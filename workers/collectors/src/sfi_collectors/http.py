"""Small bounded HTTPS client; redirects and DNS results stay inside an allowlist."""
from __future__ import annotations

import ipaddress
import socket
import time
from dataclasses import dataclass
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin, urlsplit
from urllib.request import (HTTPRedirectHandler, OpenerDirector, ProxyHandler,
                            Request, build_opener)


class FetchError(RuntimeError):
    def __init__(self, message: str, *, retryable: bool = False):
        super().__init__(message)
        self.retryable = retryable


def validate_url(url: str, allowed_hosts: frozenset[str]) -> str:
    parts = urlsplit(url)
    host = (parts.hostname or "").lower().rstrip(".")
    if parts.scheme != "https" or not host or parts.username or parts.password or parts.port not in (None, 443):
        raise FetchError("Only credential-free HTTPS URLs on port 443 are allowed")
    if not any(host == allowed or host.endswith("." + allowed) for allowed in allowed_hosts):
        raise FetchError("URL host is outside the configured source allowlist")
    try:
        addresses = {entry[4][0] for entry in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)}
    except OSError as exc:
        raise FetchError("Unable to resolve configured source host", retryable=True) from exc
    if not addresses or any(not ipaddress.ip_address(address).is_global for address in addresses):
        raise FetchError("Source host resolved to a non-public address")
    return url


@dataclass(frozen=True)
class FetchResponse:
    url: str
    content_type: str
    body: bytes


class _SafeRedirect(HTTPRedirectHandler):
    def __init__(self, allowed_hosts: frozenset[str], max_redirects: int = 4):
        self.allowed_hosts = allowed_hosts
        self.max_redirects = max_redirects
        self.redirect_count = 0

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        self.redirect_count += 1
        if self.redirect_count > self.max_redirects:
            raise FetchError("Too many source redirects")
        validate_url(urljoin(req.full_url, newurl), self.allowed_hosts)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


DEFAULT_USER_AGENT = "SFI-Collector/0.1"


def _fetch_once(url: str, allowed_hosts: frozenset[str], max_bytes: int, timeout: float, redirects: int = 4,
                user_agent: str | None = DEFAULT_USER_AGENT) -> FetchResponse:
    validate_url(url, allowed_hosts)
    redirect = _SafeRedirect(allowed_hosts, redirects)
    opener: OpenerDirector = build_opener(ProxyHandler({}), redirect)
    headers = {"Accept": "text/html,application/pdf,*/*;q=0.5"}
    # None leaves urllib's own default User-Agent in place. Some providers' firewalls
    # refuse unfamiliar crawler names (EIA answers 403 to "SFI-Collector/0.1").
    if user_agent is not None:
        headers["User-Agent"] = user_agent
    request = Request(url, headers=headers)
    try:
        with opener.open(request, timeout=timeout) as response:
            final_url = validate_url(response.geturl(), allowed_hosts)
            declared = response.headers.get("Content-Length")
            if declared and int(declared) > max_bytes:
                raise FetchError("Source response exceeds configured size limit")
            body = response.read(max_bytes + 1)
            if len(body) > max_bytes:
                raise FetchError("Source response exceeds configured size limit")
            return FetchResponse(final_url, response.headers.get_content_type().lower(), body)
    except FetchError:
        raise
    except HTTPError as exc:
        raise FetchError("Source returned a temporary HTTP error" if exc.code == 429 or 500 <= exc.code < 600 else "Source request failed",
                         retryable=exc.code == 429 or 500 <= exc.code < 600) from exc
    except (URLError, TimeoutError, OSError) as exc:
        raise FetchError("Temporary source connection failure", retryable=True) from exc
    except ValueError as exc:
        raise FetchError("Invalid source response") from exc


def fetch(url: str, allowed_hosts: frozenset[str], *, max_bytes: int = 52_428_800,
          timeout: float = 20.0, redirects: int = 4,
          user_agent: str | None = DEFAULT_USER_AGENT) -> FetchResponse:
    for attempt in range(4):
        try:
            return _fetch_once(url, allowed_hosts, max_bytes, timeout, redirects, user_agent)
        except FetchError as exc:
            if not exc.retryable or attempt == 3:
                raise
            time.sleep(min(0.5 * (2 ** attempt), 4.0))
    raise FetchError("Source request failed")
