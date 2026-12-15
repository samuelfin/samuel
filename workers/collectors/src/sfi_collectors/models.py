from dataclasses import dataclass, field
from datetime import datetime, timezone
from hashlib import sha256


@dataclass(frozen=True)
class QualityCheck:
    name: str
    outcome: str
    detail: dict[str, object] = field(default_factory=dict)


@dataclass(frozen=True)
class DiscoveredDocument:
    provider_id: str
    dataset_id: str
    title: str
    source_uri: str
    body: bytes
    mime_type: str
    kind: str = "statistical_release"
    published_at: str | None = None
    provider_record_id: str | None = None
    metadata: dict[str, object] = field(default_factory=dict)
    quality_checks: tuple[QualityCheck, ...] = ()
    retrieved_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

    @property
    def digest(self) -> str:
        return sha256(self.body).hexdigest()

    def rpc_item(self, storage_path: str) -> dict[str, object]:
        return {
            "title": self.title[:300],
            "source_uri": self.source_uri,
            "provider_record_id": self.provider_record_id,
            "published_at": self.published_at,
            "retrieved_at": self.retrieved_at,
            "content_sha256": self.digest,
            "metadata": self.metadata,
            "quality_checks": [
                {"name": check.name, "outcome": check.outcome, "detail": check.detail}
                for check in self.quality_checks
            ],
            "document": {
                "kind": self.kind,
                "mime_type": self.mime_type,
                "size_bytes": len(self.body),
                "storage_path": storage_path,
            },
        }
