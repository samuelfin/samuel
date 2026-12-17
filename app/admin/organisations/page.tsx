import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformAdmin } from "@/lib/supabase/require-platform-admin";
import { createOrganisationAction, manageOrganisationMemberAction, addSsoDomainAction, verifySsoDomainAction, revokeSsoDomainAction } from "./actions";

const roleOptions = ["owner", "admin", "analyst", "viewer"] as const;
const messages: Record<string, { text: string; error?: boolean }> = {
  created: { text: "Organisation created with its first owner." },
  updated: { text: "Organisation access updated." },
  "owner-required": { text: "Each organisation must keep at least one owner." , error: true },
  "create-failed": { text: "The organisation could not be created. Check the selected account and server setup.", error: true },
  "add-failed": { text: "That account could not be added. It may already be on this roster.", error: true },
  "change-failed": { text: "The membership change could not be saved.", error: true },
  "invalid-input": { text: "Check the organisation, account and role selections.", error: true },
  "missing-secret": { text: "Set the server-only Supabase secret to manage organisation access.", error: true },
  "domain-added": { text: "SSO domain registered. It must be verified before auto-join is active." },
  "domain-verified": { text: "SSO domain verified. Auto-join is now active for this domain." },
  "domain-revoked": { text: "SSO domain revoked. Auto-join is disabled for this domain." },
  "domain-add-failed": { text: "The SSO domain could not be added. It may already exist or be a public email domain.", error: true },
  "verify-failed": { text: "Domain verification failed.", error: true },
  "verify-two-person": { text: "Two-person review required: a different admin must verify this domain.", error: true },
  "revoke-failed": { text: "Domain revocation failed.", error: true },
};

type AuthUser = { id: string; email?: string; created_at: string; email_confirmed_at?: string | null; user_metadata?: Record<string, unknown> };
type Membership = { organisation_id: string; user_id: string; role: string; created_at: string };
type Organisation = { id: string; name: string; created_at: string; created_by: string };
type SsoDomain = { id: string; organisation_id: string; domain: string; sso_provider_id: string; default_role: string; verified: boolean; verified_at: string | null; self_verified: boolean; revoked_at: string | null; revocation_reason: string | null };

function userName(user: AuthUser, names: Map<string, string>) {
  const metadataName = user.user_metadata?.full_name;
  return names.get(user.id) || (typeof metadataName === "string" ? metadataName : "") || user.email || user.id;
}

export default async function OrganisationsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const actor = await requirePlatformAdmin();
  const { status } = await searchParams;
  const admin = createAdminClient();

  if (!admin) {
    return <main className="admin-shell"><aside className="admin-sidebar"><Link className="brand" href="/"><span className="brand-mark">S<span>•</span></span><span className="brand-copy"><strong>SAMUEL</strong><small>FINANCIAL INTELLIGENCE</small></span></Link><div className="admin-context">SFI PLATFORM <span>ADMIN</span></div><Link className="admin-nav" href="/admin">▦ &nbsp; Overview</Link><Link className="admin-nav active" href="/admin/organisations">♙ &nbsp; Organisations</Link></aside><section className="admin-main"><header className="admin-topbar"><div><Link href="/admin">Administration</Link><b>/</b><strong>Organisations</strong></div></header><div className="admin-content"><div className="admin-title-row"><div><div className="admin-eyebrow">IDENTITY · TENANT ACCESS</div><h1>Organisations<span>.</span></h1></div></div><div className="admin-setup-callout"><span className="admin-info">i</span><div><strong>Server access is not configured.</strong><p>Set the server-only <code>SUPABASE_SECRET_KEY</code> to provision organisations and manage their rosters.</p></div></div></div></section></main>;
  }

  const [{ data: organisationData, error: organisationError }, { data: memberData, error: memberError }, { data: usersData, error: usersError }, { data: profileData }, { data: domainData }] = await Promise.all([
    admin.from("organisations").select("id,name,created_at,created_by").order("created_at", { ascending: false }).limit(200),
    admin.from("organisation_members").select("organisation_id,user_id,role,created_at").order("created_at", { ascending: true }).limit(2000),
    admin.auth.admin.listUsers({ page: 1, perPage: 100 }),
    admin.from("profiles").select("id,full_name").limit(1000),
    admin.from("organisation_sso_domains").select("id,organisation_id,domain,sso_provider_id,default_role,verified,verified_at,self_verified,revoked_at,revocation_reason").order("created_at", { ascending: false }).limit(500),
  ]);
  const organisations = (organisationData ?? []) as Organisation[];
  const memberships = (memberData ?? []) as Membership[];
  const users = (usersData?.users ?? []) as AuthUser[];
  const userById = new Map(users.map((user) => [user.id, user]));
  const profileNames = new Map((profileData ?? []).filter((profile) => profile.full_name).map((profile) => [profile.id, profile.full_name as string]));
  const ssoDomains = (domainData ?? []) as SsoDomain[];
  const flash = status ? messages[status] : undefined;

  return (
    <main className="admin-shell">
      <aside className="admin-sidebar">
        <Link className="brand" href="/"><span className="brand-mark">S<span>•</span></span><span className="brand-copy"><strong>SAMUEL</strong><small>FINANCIAL INTELLIGENCE</small></span></Link>
        <div className="admin-context">SFI PLATFORM <span>ADMIN</span></div>
        <div className="admin-nav-label">CONTROL ROOM</div>
        <Link className="admin-nav" href="/admin">▦ &nbsp; Overview</Link>
        <Link className="admin-nav" href="/admin/users">♙ &nbsp; User access</Link>
        <Link className="admin-nav active" href="/admin/organisations">♧ &nbsp; Organisations</Link>
        <Link className="admin-nav" href="/admin/documents">▤ &nbsp; Document review</Link>
        <div className="admin-sidebar-foot"><span className="secure-indicator" /> ADMIN SESSION ACTIVE<br /><small>Verified on the server for each action.</small></div>
      </aside>
      <section className="admin-main">
        <header className="admin-topbar"><div><Link href="/admin">Administration</Link><b>/</b><strong>Organisations</strong></div><div className="admin-user"><span>{actor.name}</span><span className="admin-role-pill">PLATFORM ADMIN</span></div></header>
        <div className="admin-content">
          <div className="admin-title-row"><div><div className="admin-eyebrow">IDENTITY · TENANT ACCESS</div><h1>Organisations<span>.</span></h1><p>Provision institutional workspaces and manage each team roster.</p></div><span className="admin-count">{organisations.length} WORKSPACES</span></div>
          {flash && <div className={`admin-flash${flash.error ? " error" : ""}`} role="status">{flash.text}</div>}
          {(organisationError || memberError || usersError) && <div className="admin-flash error" role="status">Some access records could not be loaded. Check the access-control migration and server credentials.</div>}
          <section className="admin-panel invite-panel">
            <div className="admin-panel-heading"><div><span>PROVISION WORKSPACE</span><h2>Create an organisation</h2></div><span className="admin-count">OWNER REQUIRED</span></div>
            {users.length === 0 ? <p className="panel-note">Invite an account from <Link href="/admin/users">User access</Link> first. The first owner must be an existing account.</p> : <form className="organisation-create-form" action={createOrganisationAction}>
              <label>Organisation name<input name="name" required maxLength={160} placeholder="Institution name" /></label>
              <label>First owner<select name="firstOwner" required defaultValue=""><option value="" disabled>Select an account</option>{users.map((user) => <option key={user.id} value={user.id}>{userName(user, profileNames)}{user.email ? ` · ${user.email}` : ""}</option>)}</select></label>
              <button className="invite-submit">Create workspace <span>→</span></button>
            </form>}
            <p className="panel-note">No seat limit or subscription rule is applied here. Invite accounts from User Access, then add them to a workspace. Account selectors show the first 100 Auth users.</p>
          </section>
          <div className="organisation-list">
            {organisations.map((organisation) => {
              const roster = memberships.filter((membership) => membership.organisation_id === organisation.id);
              const assigned = new Set(roster.map((membership) => membership.user_id));
              const availableUsers = users.filter((user) => !assigned.has(user.id));
              return <section className="admin-panel organisation-panel" key={organisation.id}>
                <div className="admin-panel-heading"><div><span>INSTITUTIONAL WORKSPACE</span><h2>{organisation.name}</h2></div><span className="admin-count">{roster.length} MEMBERS</span></div>
                <div className="organisation-meta">Created {new Date(organisation.created_at).toLocaleDateString("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" })}</div>
                <div className="organisation-roster">
                  {roster.map((membership) => {
                    const user = userById.get(membership.user_id);
                    return <div className="organisation-member" key={`${membership.organisation_id}-${membership.user_id}`}>
                      <div className="organisation-member-identity"><strong>{user ? userName(user, profileNames) : "Account no longer available"}</strong><small>{user?.email ?? membership.user_id}</small></div>
                      <form action={manageOrganisationMemberAction} className="organisation-role-form">
                        <input type="hidden" name="organisationId" value={organisation.id} /><input type="hidden" name="userId" value={membership.user_id} /><input type="hidden" name="operation" value="set_role" />
                        <label className="visually-hidden" htmlFor={`role-${organisation.id}-${membership.user_id}`}>Role for {user?.email ?? "member"}</label>
                        <select id={`role-${organisation.id}-${membership.user_id}`} name="role" defaultValue={membership.role}>{roleOptions.map((role) => <option key={role} value={role}>{role}</option>)}</select>
                        <button className="role-action">Save role</button>
                      </form>
                      <form action={manageOrganisationMemberAction}>
                        <input type="hidden" name="organisationId" value={organisation.id} /><input type="hidden" name="userId" value={membership.user_id} /><input type="hidden" name="operation" value="remove" />
                        <button className="role-action revoke">Revoke access</button>
                      </form>
                    </div>;
                  })}
                  {roster.length === 0 && <p className="table-empty">No members are recorded for this workspace.</p>}
                </div>
                {availableUsers.length > 0 ? <form action={manageOrganisationMemberAction} className="organisation-add-form">
                  <input type="hidden" name="organisationId" value={organisation.id} /><input type="hidden" name="operation" value="add" />
                  <label>Add existing account<select name="userId" required defaultValue=""><option value="" disabled>Select an account</option>{availableUsers.map((user) => <option key={user.id} value={user.id}>{userName(user, profileNames)}{user.email ? ` · ${user.email}` : ""}</option>)}</select></label>
                  <label>Role<select name="role" defaultValue="viewer">{roleOptions.map((role) => <option key={role} value={role}>{role}</option>)}</select></label>
                  <button className="invite-submit">Add member <span>→</span></button>
                </form> : <p className="panel-note">All currently listed accounts are already on this roster.</p>}
                <div className="organisation-sso-domains">
                  <h3>SSO domains</h3>
                  {ssoDomains.filter((d) => d.organisation_id === organisation.id).map((d) => (
                    <div className="sso-domain-row" key={d.id}>
                      <div className="sso-domain-info">
                        <strong>{d.domain}</strong>
                        <small>Provider: {d.sso_provider_id} · Role: {d.default_role}</small>
                        <small>
                          {d.revoked_at ? `Revoked: ${d.revocation_reason ?? "No reason"}` :
                           d.verified ? `Verified${d.self_verified ? " (self)" : ""}` : "Unverified"}
                        </small>
                      </div>
                      {!d.verified && !d.revoked_at && (
                        <form action={verifySsoDomainAction} className="sso-domain-action-form">
                          <input type="hidden" name="domainId" value={d.id} />
                          <select name="method" required defaultValue="">
                            <option value="" disabled>Method</option>
                            <option value="dns_txt">DNS TXT</option>
                            <option value="admin_attestation">Admin attestation</option>
                            <option value="document_review">Document review</option>
                          </select>
                          <input name="evidence" required placeholder="Evidence" />
                          <button className="role-action">Verify</button>
                        </form>
                      )}
                      {!d.revoked_at && (
                        <form action={revokeSsoDomainAction} className="sso-domain-action-form">
                          <input type="hidden" name="domainId" value={d.id} />
                          <input name="reason" required placeholder="Revocation reason" />
                          <button className="role-action revoke">Revoke</button>
                        </form>
                      )}
                    </div>
                  ))}
                  <form action={addSsoDomainAction} className="sso-domain-add-form">
                    <input type="hidden" name="organisationId" value={organisation.id} />
                    <label>Domain<input name="domain" required placeholder="corp.example.com" /></label>
                    <label>SSO provider ID<input name="ssoProviderId" required placeholder="Provider UUID from Supabase" /></label>
                    <label>Default role<select name="defaultRole" defaultValue="viewer"><option value="viewer">viewer</option><option value="analyst">analyst</option></select></label>
                    <button className="invite-submit">Register SSO domain <span>→</span></button>
                  </form>
                </div>
              </section>;
            })}
            {organisations.length === 0 && !organisationError && <section className="admin-panel"><p className="table-empty">No institutional workspaces yet. Create the first one above when an organisation is ready to provision.</p></section>}
          </div>
          <Link className="admin-back-link" href="/admin">← Back to administration</Link>
        </div>
      </section>
    </main>
  );
}
