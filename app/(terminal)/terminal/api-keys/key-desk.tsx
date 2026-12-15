"use client";

import { useActionState } from "react";
import { createKeyAction, revokeKeyAction, type KeyActionState } from "./actions";

type Organisation = { id: string; name: string; role: string };
type ApiKey = { id: string; label: string; key_prefix: string; scopes: string[]; rate_limit_per_minute: number; created_at: string; last_used_at: string | null; revoked_at: string | null; organisation_id: string };

const initial: KeyActionState = {};
const scopeLabels = [
  ["announcements.read", "Published announcements"],
  ["financials.read", "Approved financial statements"],
  ["economy.read", "Approved economic observations"],
  ["offers.read", "Published public offers"],
];

export function ApiKeyDesk({ organisations, keys, canCreate }: { organisations: Organisation[]; keys: ApiKey[]; canCreate: boolean }) {
  const [state, action, pending] = useActionState(createKeyAction, initial);
  return <div className="api-key-desk">
    <section className="surface-card">
      <div className="section-heading"><div><p className="eyebrow">DEVELOPER ACCESS</p><h2>Create an API key</h2></div><span className="status-pill">Free · no billing</span></div>
      {!canCreate ? <p>API key creation requires API access and an organisation owner or admin role.</p> : organisations.length === 0 ? <p>You need an organisation membership to create API keys. Ask an organisation owner to add you.</p> : <form action={action} className="api-key-form">
        <label>Organisation<select name="organisation_id" required>{organisations.map((org) => <option key={org.id} value={org.id}>{org.name} · {org.role}</option>)}</select></label>
        <label>Key label<input name="label" maxLength={100} required placeholder="Reporting integration" /></label>
        <fieldset><legend>Read scopes</legend>{scopeLabels.map(([scope, label]) => <label className="api-scope" key={scope}><input type="checkbox" name="scopes" value={scope} />{label}</label>)}</fieldset>
        <p className="muted">Limit: 60 requests per minute per key. Secret is shown once. Only rows with active redistribution rights are returned.</p>
        <button className="button-primary" disabled={pending}>{pending ? "Creating…" : "Create key"}</button>
      </form>}
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
      {state.secret && <div className="key-once" role="status"><strong>{state.success}</strong><code>{state.secret}</code></div>}
    </section>
    <section className="surface-card"><div className="section-heading"><div><p className="eyebrow">ORGANISATION KEYS</p><h2>Existing keys</h2></div></div>
      {keys.length === 0 ? <p>No API keys have been created.</p> : <div className="table-scroll"><table><thead><tr><th>Organisation</th><th>Key</th><th>Scopes</th><th>Last used</th><th>Status</th><th /></tr></thead><tbody>
        {keys.map((key) => <tr key={key.id}><td>{organisations.find((org) => org.id === key.organisation_id)?.name ?? "Organisation"}</td><td>{key.label}<br /><code>{key.key_prefix}…</code></td><td>{key.scopes.join(", ")}</td><td>{key.last_used_at ? new Date(key.last_used_at).toLocaleString() : "Never"}</td><td>{key.revoked_at ? "Revoked" : "Active"}</td><td>{!key.revoked_at && <form action={revokeKeyAction}><input type="hidden" name="key_id" value={key.id} /><button className="button-secondary" type="submit">Revoke</button></form>}</td></tr>)}
      </tbody></table></div>}
    </section>
  </div>;
}
