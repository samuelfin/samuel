import Link from "next/link";

export default function ApiDocsPage() {
  return <main className="api-docs"><p className="eyebrow">SAMUEL FINANCIAL INTELLIGENCE</p><h1>Data API v1</h1>
    <p>Use a scoped API key to retrieve approved SFI records. Access is currently free. There are no payment or billing endpoints.</p>
    <h2>Authentication</h2><p>Send the secret in the HTTPS Authorization header. Copy it when created; SFI stores only a hash.</p><pre><code>Authorization: Bearer sfi_live_…</code></pre>
    <h2>Resources and scopes</h2><ul><li><code>GET /api/v1/announcements</code> — <code>announcements.read</code></li><li><code>GET /api/v1/financial_statements</code> — <code>financials.read</code></li><li><code>GET /api/v1/economic_observations</code> — <code>economy.read</code></li><li><code>GET /api/v1/public_offers</code> — <code>offers.read</code></li></ul>
    <h2>Pagination and limits</h2><p>Pass <code>limit</code> from 1 to 100. Follow <code>meta.next_cursor</code> as the opaque <code>cursor</code> query parameter. Each key is limited to 60 requests per minute. Responses include <code>X-RateLimit-Limit</code> and <code>X-RateLimit-Remaining</code>.</p>
    <h2>Provenance and rights</h2><p>Responses include the source title, source URI, page where available, retrieval timestamp and licence ID. Only approved records with active redistribution permission are eligible. API availability does not grant rights to republish beyond your applicable agreements. Missing and unverified figures remain absent.</p>
    <h2>Unavailable data</h2><p>NGX market prices are not provided. Company profile redistribution rights and licensing for analyst-compiled histories remain open decisions; those records are not part of this API.</p>
    <p><Link href="/api/openapi.json">OpenAPI 3.1 specification</Link> · <Link href="/terminal/api-keys">Manage API keys</Link></p>
  </main>;
}
