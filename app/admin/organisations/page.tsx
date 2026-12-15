import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformAdmin } from "@/lib/supabase/require-platform-admin";
import { createOrganisationAction, manageOrganisationMemberAction } from "./actions";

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
};

type AuthUser = { id: string; email?: string; created_at: string; email_confirmed_at?: string | null; user_metadata?: Record<string, unknown> };
type Membership = { organisation_id: string; user_id: string; role: string; created_at: string };
type Organisation = { id: string; name: string; created_at: string; created_by: string };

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

  const [{ data: organisationData, error: organisationError }, { data: memberData, error: memberError }, { data: usersData, error: usersError }, { data: profileData }] = await Promise.all([
    admin.from("organisations").select("id,name,created_at,created_by").order("created_at", { ascending: false }).limit(200),
    admin.from("organisation_members").select("organisation_id,user_id,role,created_at").order("created_at", { ascending: true }).limit(2000),
    admin.auth.admin.listUsers({ page: 1, perPage: 100 }),
    admin.from("profiles").select("id,full_name").limit(1000),
  ]);
  const organisations = (organisationData ?? []) as Organisation[];
  const memberships = (memberData ?? []) as Membership[];
  const users = (usersData?.users ?? []) as AuthUser[];
  const userById = new Map(users.map((user) => [user.id, user]));
  const profileNames = new Map((profileData ?? []).filter((profile) => profile.full_name).map((profile) => [profile.id, profile.full_name as string]));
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
