from __future__ import annotations

import unittest
from unittest.mock import patch

from sfi_collectors.discovery import discover_documents
from sfi_collectors.http import FetchError, FetchResponse, fetch, validate_url
from sfi_collectors.models import DiscoveredDocument
from sfi_collectors.quality import document_checks
from sfi_collectors.storage import PendingObjectStore
from sfi_collectors.writer import CollectorWriter


class CollectorTests(unittest.TestCase):
    def test_refuses_non_https_and_credentials(self) -> None:
        hosts = frozenset({"cbn.gov.ng"})
        with self.assertRaises(FetchError):
            validate_url("http://www.cbn.gov.ng/file.pdf", hosts)
        with self.assertRaises(FetchError):
            validate_url("https://name@www.cbn.gov.ng/file.pdf", hosts)

    @patch("sfi_collectors.http.socket.getaddrinfo", return_value=[(0, 0, 0, "", ("127.0.0.1", 443))])
    def test_refuses_private_dns_results(self, _dns) -> None:
        with self.assertRaises(FetchError):
            validate_url("https://www.cbn.gov.ng/", frozenset({"cbn.gov.ng"}))

    @patch("sfi_collectors.http.time.sleep")
    @patch("sfi_collectors.http._fetch_once")
    def test_retries_temporary_failures_with_a_bound(self, request, sleep) -> None:
        expected = FetchResponse("https://www.cbn.gov.ng/", "text/html", b"ok")
        request.side_effect = [FetchError("temporary", retryable=True), expected]
        self.assertEqual(fetch("https://www.cbn.gov.ng/", frozenset({"cbn.gov.ng"})), expected)
        self.assertEqual(request.call_count, 2)
        sleep.assert_called_once_with(0.5)

    @patch("sfi_collectors.http.time.sleep")
    @patch("sfi_collectors.http._fetch_once", side_effect=FetchError("permanent"))
    def test_does_not_retry_permanent_failures(self, request, sleep) -> None:
        with self.assertRaises(FetchError):
            fetch("https://www.cbn.gov.ng/", frozenset({"cbn.gov.ng"}))
        request.assert_called_once()
        sleep.assert_not_called()

    def test_discovery_follows_only_documents_in_configured_hosts(self) -> None:
        root = "https://www.cbn.gov.ng/releases"
        pdf_url = "https://www.cbn.gov.ng/files/release.pdf"
        html = b'<title>CBN releases</title><a href="/files/release.pdf">Policy release</a><a href="https://evil.example/attack.pdf">bad</a>'
        with patch("sfi_collectors.discovery.fetch", side_effect=[
            FetchResponse(root, "text/html", html),
            FetchResponse(pdf_url, "application/pdf", b"%PDF-1.7 fake fixture"),
        ]) as mocked:
            found = discover_documents(root, frozenset({"cbn.gov.ng"}))
        self.assertEqual([(row[0], row[1], row[3]) for row in found], [(pdf_url, "Policy release", "application/pdf")])
        self.assertEqual(mocked.call_count, 2)

    def test_discovery_surfaces_failed_document_downloads(self) -> None:
        root = "https://www.cbn.gov.ng/releases"
        html = b'<a href="/files/release.pdf">Policy release</a>'
        with patch("sfi_collectors.discovery.fetch", side_effect=[
            FetchResponse(root, "text/html", html), FetchError("temporary source failure"),
        ]):
            with self.assertRaises(FetchError):
                discover_documents(root, frozenset({"cbn.gov.ng"}))

    def test_checksum_and_quality_are_deterministic(self) -> None:
        document = DiscoveredDocument("cbn", "cbn.publications", "Release", "https://www.cbn.gov.ng/r.pdf", b"%PDF-1.7", "application/pdf")
        self.assertEqual(len(document.digest), 64)
        outcomes = {item.name: item.outcome for item in document_checks(document.title, document.source_uri, document.body, document.mime_type)}
        self.assertTrue(all(outcome == "pass" for outcome in outcomes.values()))

    def test_storage_and_database_endpoints_require_tls(self) -> None:
        with patch.dict("os.environ", {
            "COLLECTOR_S3_ENDPOINT": "http://127.0.0.1:9000",
            "COLLECTOR_S3_BUCKET": "private", "COLLECTOR_S3_ACCESS_KEY": "test",
            "COLLECTOR_S3_SECRET_KEY": "test",
        }, clear=True), self.assertRaises(RuntimeError):
            PendingObjectStore()
        with self.assertRaises(RuntimeError):
            CollectorWriter("postgresql://user:password@db.example/sfi")

    def test_storage_refuses_a_bucket_the_document_desk_does_not_use(self) -> None:
        with patch.dict("os.environ", {"COLLECTOR_S3_ENDPOINT": "https://project.storage.supabase.co/storage/v1/s3",
                                        "COLLECTOR_S3_BUCKET": "other"}, clear=True), self.assertRaises(RuntimeError):
            PendingObjectStore()


if __name__ == "__main__":
    unittest.main()


class UserAgentTests(unittest.TestCase):
    """Some provider firewalls refuse unfamiliar crawler names; callers may omit ours."""

    def _sent_headers(self, **kwargs):
        from sfi_collectors import http

        captured = {}

        class FakeResponse:
            headers = type("H", (), {"get": staticmethod(lambda *_: None), "get_content_type": staticmethod(lambda: "application/json")})()

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

            def geturl(self):
                return "https://api.eia.gov/v2/x"

            def read(self, _n):
                return b"{}"

        class FakeOpener:
            def open(self, request, timeout):
                captured.update({key.lower(): value for key, value in request.header_items()})
                return FakeResponse()

        with patch.object(http, "validate_url", side_effect=lambda url, hosts: url), \
                patch.object(http, "build_opener", return_value=FakeOpener()):
            http.fetch("https://api.eia.gov/v2/x", frozenset({"api.eia.gov"}), **kwargs)
        return captured

    def test_default_sends_collector_user_agent(self):
        self.assertEqual(self._sent_headers().get("user-agent"), "SFI-Collector/0.1")

    def test_none_leaves_user_agent_to_urllib(self):
        self.assertNotIn("user-agent", self._sent_headers(user_agent=None))
