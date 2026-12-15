"""Supabase S3 adapter authenticated as a restricted collector Auth identity."""
from __future__ import annotations

import json
import os
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, Request, build_opener


def _required(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise RuntimeError(f"Storage authentication is missing {name}")
    return value


def _access_token() -> str:
    base_url = _required("COLLECTOR_SUPABASE_URL").rstrip("/")
    parsed = urlsplit(base_url)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise RuntimeError("Supabase Auth URL must be a credential-free HTTPS origin")
    endpoint = f"{base_url}/auth/v1/token?grant_type=password"
    body = json.dumps({
        "email": _required("COLLECTOR_AUTH_EMAIL"),
        "password": _required("COLLECTOR_AUTH_PASSWORD"),
    }).encode("utf-8")
    request = Request(endpoint, data=body, method="POST", headers={
        "apikey": _required("COLLECTOR_SUPABASE_ANON_KEY"),
        "Content-Type": "application/json",
        "Accept": "application/json",
    })
    try:
        with build_opener(ProxyHandler({})).open(request, timeout=15) as response:
            token = json.loads(response.read(65536)).get("access_token")
    except Exception as exc:
        raise RuntimeError("Could not authenticate the restricted collector identity") from exc
    if not isinstance(token, str) or not token:
        raise RuntimeError("Supabase Auth did not return a collector session token")
    return token


class PendingObjectStore:
    def __init__(self) -> None:
        endpoint_url = _required("COLLECTOR_S3_ENDPOINT")
        endpoint = urlsplit(endpoint_url)
        if endpoint.scheme != "https" or not endpoint.hostname or endpoint.username or endpoint.password or endpoint.query or endpoint.fragment:
            raise RuntimeError("Supabase Storage S3 endpoint must be a credential-free HTTPS URL")
        if not endpoint.path.rstrip("/").endswith("/storage/v1/s3"):
            raise RuntimeError("Configure the Supabase Storage S3 endpoint from project settings")
        self.bucket = os.environ.get("COLLECTOR_S3_BUCKET", "source-documents")
        if self.bucket != "source-documents":
            raise RuntimeError("Collector objects must use the document desk's private source-documents bucket")

        # S3 access keys created in project settings bypass RLS and cover every
        # bucket. Instead use the documented S3 session-token flow: project ref
        # + anon key + the short-lived JWT of the registered collector identity.
        project_ref = os.environ.get("COLLECTOR_S3_ACCESS_KEY_ID", "").strip()
        if not project_ref:
            project_ref = endpoint.hostname.split(".", 1)[0]
        anon_key = _required("COLLECTOR_SUPABASE_ANON_KEY")
        access_token = _access_token()

        import boto3
        from botocore.config import Config

        region = _required("COLLECTOR_S3_REGION")
        self.client = boto3.client(
            "s3", endpoint_url=endpoint_url, region_name=region,
            aws_access_key_id=project_ref, aws_secret_access_key=anon_key, aws_session_token=access_token,
            config=Config(s3={"addressing_style": "path"}),
        )

    def put(self, digest: str, body: bytes, content_type: str) -> str:
        key = f"collector-pending/{digest}"
        try:
            self.client.put_object(Bucket=self.bucket, Key=key, Body=body, ContentType=content_type)
        except Exception as exc:
            # Hash-based object keys are immutable. A conflict on an existing key
            # represents the exact same bytes; callers leave the existing object.
            response = getattr(exc, "response", {})
            code = response.get("Error", {}).get("Code") if isinstance(response, dict) else None
            if code not in {"409", "412", "EntityAlreadyExists", "PreconditionFailed"}:
                raise RuntimeError("Could not store the private pending document") from exc
        return key
