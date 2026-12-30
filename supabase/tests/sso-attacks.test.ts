import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDatabase, createUser, createSsoUser, expectSqlError } from "./db";

let db: PGlite;
let admin: string;
let orgId: string;
const SSO_PROVIDER = "mock-saml-provider-id";
const CORP_DOMAIN = "acmecorp.test";

beforeAll(async () => {
  db = await createTestDatabase();
  admin = await createUser(db, { admin: true });

  // Create an org and register a verified SSO domain
  const { rows } = await db.query<{ create_organisation_with_owner: string }>(
    "select public.create_organisation_with_owner($1, 'Acme Corp', $2)", [admin, admin],
  );
  orgId = rows[0].create_organisation_with_owner;

  // Enable the server-side SSO switch
  await db.query("select public.set_platform_setting('sso.enabled', 'true'::jsonb, $1)", [admin]);

  // Add and verify the SSO domain
  const { rows: domainRows } = await db.query<{ add_sso_domain: string }>(
    "select public.add_sso_domain($1, $2, $3, $4, 'viewer')",
    [admin, orgId, CORP_DOMAIN, SSO_PROVIDER],
  );
  const domainId = domainRows[0].add_sso_domain;
  await db.query(
    "select public.verify_sso_domain($1, $2, 'admin_attestation', 'Manual check for test')",
    [admin, domainId],
  );
}, 180_000);

describe("SSO attack tests", () => {
  // 1. Unverified domain -> no auto-join
  it("does not auto-join when the domain is unverified", async () => {
    const unverifiedDomain = "unverified.test";
    await db.query(
      "select public.add_sso_domain($1, $2, $3, $4, 'viewer')",
      [admin, orgId, unverifiedDomain, SSO_PROVIDER],
    );
    const user = await createSsoUser(db, SSO_PROVIDER, `alice@${unverifiedDomain}`);
    await db.query("select public.sso_auto_join($1)", [user]);
    const { rows } = await db.query(
      "select 1 from public.organisation_members where user_id = $1 and organisation_id = $2",
      [user, orgId],
    );
    expect(rows).toHaveLength(0);
  });

  // 2. Password user at same domain -> no auto-join
  it("does not auto-join a password-only user at the same domain", async () => {
    const user = await createUser(db, { email: `bob@${CORP_DOMAIN}` });
    // No SSO identity — just a plain user
    await db.query("select public.sso_auto_join($1)", [user]);
    const { rows } = await db.query(
      "select 1 from public.organisation_members where user_id = $1 and organisation_id = $2",
      [user, orgId],
    );
    expect(rows).toHaveLength(0);
  });

  // 3. Magic-link user at same domain -> no auto-join
  it("does not auto-join a magic-link user (no sso: identity)", async () => {
    const user = await createUser(db, { email: `carol@${CORP_DOMAIN}` });
    // Insert a magic-link identity (not sso:)
    await db.query(
      "insert into auth.identities (id, user_id, provider) values ($1, $2, 'email')",
      [crypto.randomUUID(), user],
    );
    await db.query("select public.sso_auto_join($1)", [user]);
    const { rows } = await db.query(
      "select 1 from public.organisation_members where user_id = $1 and organisation_id = $2",
      [user, orgId],
    );
    expect(rows).toHaveLength(0);
  });

  // 4. No domain claim -> no membership + RLS denial on direct insert
  it("denies direct membership insert from authenticated user", async () => {
    const user = await createUser(db);
    const err = await asUser(db, user, () => expectSqlError(db.query(
      "insert into public.organisation_members (organisation_id, user_id, role) values ($1, $2, 'viewer')",
      [orgId, user],
    )));
    expect(err.code).toBe("42501");
  });

  // 5. Role escalation: default_role CHECK rejects owner/admin
  it("rejects owner/admin as default_role via CHECK constraint", async () => {
    const ownerErr = await expectSqlError(db.query(
      "select public.add_sso_domain($1, $2, 'escalation-owner.test', $3, 'owner')",
      [admin, orgId, SSO_PROVIDER],
    ));
    expect(ownerErr.code).toBe("23514"); // check_violation

    const adminErr = await expectSqlError(db.query(
      "select public.add_sso_domain($1, $2, 'escalation-admin.test', $3, 'admin')",
      [admin, orgId, SSO_PROVIDER],
    ));
    expect(adminErr.code).toBe("23514");
  });

  // 6. Already-a-member -> no downgrade
  it("does not downgrade an existing member via auto-join", async () => {
    const user = await createSsoUser(db, SSO_PROVIDER, `existing@${CORP_DOMAIN}`);
    // Add as analyst first
    await db.query(
      "select public.manage_organisation_member($1, $2, $3, 'add', 'analyst')",
      [admin, orgId, user],
    );
    // Auto-join should be a no-op — domain default_role is 'viewer'
    await db.query("select public.sso_auto_join($1)", [user]);
    const { rows } = await db.query<{ role: string }>(
      "select role from public.organisation_members where user_id = $1 and organisation_id = $2",
      [user, orgId],
    );
    expect(rows[0].role).toBe("analyst");
  });

  // 7. Removed member -> not re-added
  it("does not re-add a previously removed member", async () => {
    const user = await createSsoUser(db, SSO_PROVIDER, `removed@${CORP_DOMAIN}`);
    // Add then remove
    await db.query("select public.manage_organisation_member($1, $2, $3, 'add', 'viewer')", [admin, orgId, user]);
    await db.query("select public.manage_organisation_member($1, $2, $3, 'remove', null)", [admin, orgId, user]);
    // Auto-join should refuse because the removal audit log exists
    await db.query("select public.sso_auto_join($1)", [user]);
    const { rows } = await db.query(
      "select 1 from public.organisation_members where user_id = $1 and organisation_id = $2",
      [user, orgId],
    );
    expect(rows).toHaveLength(0);
  });

  // 8. Duplicate domain -> unique violation
  it("rejects duplicate domain registration", async () => {
    const err = await expectSqlError(db.query(
      "select public.add_sso_domain($1, $2, $3, $4, 'viewer')",
      [admin, orgId, CORP_DOMAIN, SSO_PROVIDER],
    ));
    expect(err.code).toBe("23505"); // unique_violation
  });

  // 9. Public email domains -> CHECK violation
  it("rejects public email domains", async () => {
    for (const domain of ["gmail.com", "outlook.com", "yahoo.com", "icloud.com", "proton.me"]) {
      const err = await expectSqlError(db.query(
        "select public.add_sso_domain($1, $2, $3, $4, 'viewer')",
        [admin, orgId, domain, SSO_PROVIDER],
      ));
      expect(err.code).toBe("23514"); // check_violation
    }
  });

  // 10. Invalid domain formats -> CHECK violation
  it("rejects invalid domain formats", async () => {
    for (const domain of ["", "UPPER.com", "-dash.com", "no_underscore.com", "a", ".dotstart.com"]) {
      const err = await expectSqlError(db.query(
        "select public.add_sso_domain($1, $2, $3, $4, 'viewer')",
        [admin, orgId, domain, SSO_PROVIDER],
      ));
      expect(err.code).toBeTruthy();
    }
  });

  // 11. Server switch off -> sso_auto_join no-op
  it("sso_auto_join is a no-op when server switch is off", async () => {
    await db.query("select public.set_platform_setting('sso.enabled', 'false'::jsonb, $1)", [admin]);
    const user = await createSsoUser(db, SSO_PROVIDER, `switchoff@${CORP_DOMAIN}`);
    await db.query("select public.sso_auto_join($1)", [user]);
    const { rows } = await db.query(
      "select 1 from public.organisation_members where user_id = $1 and organisation_id = $2",
      [user, orgId],
    );
    expect(rows).toHaveLength(0);
    // Re-enable for remaining tests
    await db.query("select public.set_platform_setting('sso.enabled', 'true'::jsonb, $1)", [admin]);
  });

  // 12. Client bypass + server switch off -> no org membership
  it("server switch prevents membership even if client bypassed", async () => {
    await db.query("select public.set_platform_setting('sso.enabled', 'false'::jsonb, $1)", [admin]);
    const user = await createSsoUser(db, SSO_PROVIDER, `bypass@${CORP_DOMAIN}`);
    // Even with valid SSO identity and verified domain, server blocks
    await db.query("select public.sso_auto_join($1)", [user]);
    const { rows } = await db.query(
      "select 1 from public.organisation_members where user_id = $1",
      [user],
    );
    expect(rows).toHaveLength(0);
    await db.query("select public.set_platform_setting('sso.enabled', 'true'::jsonb, $1)", [admin]);
  });

  // 13. Revoked domain -> no auto-join
  it("does not auto-join on a revoked domain", async () => {
    const revokedDomain = "revoked.test";
    const { rows: dRows } = await db.query<{ add_sso_domain: string }>(
      "select public.add_sso_domain($1, $2, $3, $4, 'viewer')",
      [admin, orgId, revokedDomain, SSO_PROVIDER],
    );
    const domainId = dRows[0].add_sso_domain;
    await db.query("select public.verify_sso_domain($1, $2, 'admin_attestation', 'test')", [admin, domainId]);
    await db.query("select public.revoke_sso_domain($1, $2, 'Testing revocation')", [admin, domainId]);

    const user = await createSsoUser(db, SSO_PROVIDER, `eve@${revokedDomain}`);
    await db.query("select public.sso_auto_join($1)", [user]);
    const { rows } = await db.query(
      "select 1 from public.organisation_members where user_id = $1",
      [user],
    );
    expect(rows).toHaveLength(0);
  });

  // 14. Self-verification recorded (rule 9)
  it("records self_verified when verifier is the creator", async () => {
    const selfDomain = "selfverify.test";
    const { rows: dRows } = await db.query<{ add_sso_domain: string }>(
      "select public.add_sso_domain($1, $2, $3, $4, 'viewer')",
      [admin, orgId, selfDomain, SSO_PROVIDER],
    );
    const domainId = dRows[0].add_sso_domain;
    // admin is both creator and verifier -> self_verified must be true
    await db.query("select public.verify_sso_domain($1, $2, 'admin_attestation', 'Self test')", [admin, domainId]);
    const { rows } = await db.query<{ self_verified: boolean }>(
      "select self_verified from public.organisation_sso_domains where id = $1",
      [domainId],
    );
    expect(rows[0].self_verified).toBe(true);
  });

  // 15. No hard deletes (rule 6)
  it("blocks DELETE on organisation_sso_domains", async () => {
    const delDomain = "nodelete.test";
    const { rows: dRows } = await db.query<{ add_sso_domain: string }>(
      "select public.add_sso_domain($1, $2, $3, $4, 'viewer')",
      [admin, orgId, delDomain, SSO_PROVIDER],
    );
    const err = await expectSqlError(db.query(
      "delete from public.organisation_sso_domains where id = $1",
      [dRows[0].add_sso_domain],
    ));
    expect(err.code).toBe("42501");
    expect(err.message).toContain("cannot be deleted");
  });

  // 16. SSO provider mismatch -> no auto-join
  it("does not auto-join when SSO provider ID does not match domain record", async () => {
    const user = await createSsoUser(db, "wrong-provider-id", `mismatch@${CORP_DOMAIN}`);
    await db.query("select public.sso_auto_join($1)", [user]);
    const { rows } = await db.query(
      "select 1 from public.organisation_members where user_id = $1 and organisation_id = $2",
      [user, orgId],
    );
    expect(rows).toHaveLength(0);
  });

  // 17. Write-once: verification fields cannot be changed once set
  it("blocks changing verification fields once set", async () => {
    const woDomain = "writeonce-verify.test";
    const { rows: dRows } = await db.query<{ add_sso_domain: string }>(
      "select public.add_sso_domain($1, $2, $3, $4, 'viewer')",
      [admin, orgId, woDomain, SSO_PROVIDER],
    );
    const domainId = dRows[0].add_sso_domain;
    await db.query("select public.verify_sso_domain($1, $2, 'dns_txt', 'TXT record found')", [admin, domainId]);

    // Try to change verified_at
    const err1 = await expectSqlError(db.query(
      "update public.organisation_sso_domains set verified_at = now() where id = $1",
      [domainId],
    ));
    expect(err1.code).toBe("23514");
    expect(err1.message).toContain("write-once");

    // Try to change verification_method
    const err2 = await expectSqlError(db.query(
      "update public.organisation_sso_domains set verification_method = 'document_review' where id = $1",
      [domainId],
    ));
    expect(err2.code).toBe("23514");

    // Try to change verification_evidence
    const err3 = await expectSqlError(db.query(
      "update public.organisation_sso_domains set verification_evidence = 'tampered' where id = $1",
      [domainId],
    ));
    expect(err3.code).toBe("23514");
  });

  // 18. Write-once: revocation fields cannot be changed once set
  it("blocks changing revocation fields once set", async () => {
    const woDomain = "writeonce-revoke.test";
    const { rows: dRows } = await db.query<{ add_sso_domain: string }>(
      "select public.add_sso_domain($1, $2, $3, $4, 'viewer')",
      [admin, orgId, woDomain, SSO_PROVIDER],
    );
    const domainId = dRows[0].add_sso_domain;
    await db.query("select public.verify_sso_domain($1, $2, 'admin_attestation', 'test')", [admin, domainId]);
    await db.query("select public.revoke_sso_domain($1, $2, 'Revoked for write-once test')", [admin, domainId]);

    // Try to change revoked_at
    const err1 = await expectSqlError(db.query(
      "update public.organisation_sso_domains set revoked_at = now() where id = $1",
      [domainId],
    ));
    expect(err1.code).toBe("23514");
    expect(err1.message).toContain("write-once");

    // Try to change revocation_reason
    const err2 = await expectSqlError(db.query(
      "update public.organisation_sso_domains set revocation_reason = 'tampered' where id = $1",
      [domainId],
    ));
    expect(err2.code).toBe("23514");

    // Try to change revoked_by to a different user
    const otherAdmin = await createUser(db, { admin: true });
    const err3 = await expectSqlError(db.query(
      "update public.organisation_sso_domains set revoked_by = $1 where id = $2",
      [otherAdmin, domainId],
    ));
    expect(err3.code).toBe("23514");
  });

  // 19. Fix 1: direct RLS removal writes audit row, blocking SSO re-add
  it("does not re-add a member removed via direct RLS delete", async () => {
    const orgAdmin = await createSsoUser(db, SSO_PROVIDER, `orgadmin@${CORP_DOMAIN}`);
    await db.query("select public.manage_organisation_member($1, $2, $3, 'add', 'admin')", [admin, orgId, orgAdmin]);
    const member = await createSsoUser(db, SSO_PROVIDER, `rlsremoved@${CORP_DOMAIN}`);
    await db.query("select public.manage_organisation_member($1, $2, $3, 'add', 'viewer')", [admin, orgId, member]);
    // Simulate org admin removing via direct RLS DELETE — set JWT claim so the
    // AFTER DELETE trigger records the correct actor, then delete as superuser
    // (PGlite has no real RLS; we're testing the trigger, not the policy).
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [orgAdmin]);
    await db.query(
      "delete from public.organisation_members where organisation_id = $1 and user_id = $2",
      [orgId, member],
    );
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
    // The AFTER DELETE trigger should have written the audit row
    const { rows: audit } = await db.query(
      "select 1 from public.audit_logs where subject_user_id = $1 and action = 'organisation.member_removed'",
      [member],
    );
    expect(audit.length).toBeGreaterThanOrEqual(1);
    // SSO auto-join must not re-add
    await db.query("select public.sso_auto_join($1)", [member]);
    const { rows } = await db.query(
      "select 1 from public.organisation_members where user_id = $1 and organisation_id = $2",
      [member, orgId],
    );
    expect(rows).toHaveLength(0);
  });

  // 20. Fix 2: immutable field — repointing organisation_id blocked
  it("blocks repointing organisation_id on a domain record", async () => {
    const admin2 = await createUser(db, { admin: true });
    const { rows: org2Rows } = await db.query<{ create_organisation_with_owner: string }>(
      "select public.create_organisation_with_owner($1, 'Other Corp', $2)", [admin2, admin2],
    );
    const org2 = org2Rows[0].create_organisation_with_owner;
    const { rows: dRows } = await db.query<{ add_sso_domain: string }>(
      "select public.add_sso_domain($1, $2, 'repoint-org.test', $3, 'viewer')",
      [admin, orgId, SSO_PROVIDER],
    );
    const err = await expectSqlError(db.query(
      "update public.organisation_sso_domains set organisation_id = $1 where id = $2",
      [org2, dRows[0].add_sso_domain],
    ));
    expect(err.code).toBe("23514");
    expect(err.message).toContain("immutable");
  });

  // 21. Fix 2: immutable field — repointing sso_provider_id blocked
  it("blocks repointing sso_provider_id on a domain record", async () => {
    const { rows: dRows } = await db.query<{ add_sso_domain: string }>(
      "select public.add_sso_domain($1, $2, 'repoint-prov.test', $3, 'viewer')",
      [admin, orgId, SSO_PROVIDER],
    );
    const err = await expectSqlError(db.query(
      "update public.organisation_sso_domains set sso_provider_id = 'hijacked-provider' where id = $1",
      [dRows[0].add_sso_domain],
    ));
    expect(err.code).toBe("23514");
    expect(err.message).toContain("immutable");
  });

  // 22. Fix 2: verified cannot be reverted true -> false
  it("blocks reverting verified from true to false", async () => {
    const { rows: dRows } = await db.query<{ add_sso_domain: string }>(
      "select public.add_sso_domain($1, $2, 'no-unverify.test', $3, 'viewer')",
      [admin, orgId, SSO_PROVIDER],
    );
    const domainId = dRows[0].add_sso_domain;
    await db.query("select public.verify_sso_domain($1, $2, 'admin_attestation', 'test')", [admin, domainId]);
    const err = await expectSqlError(db.query(
      "update public.organisation_sso_domains set verified = false where id = $1",
      [domainId],
    ));
    expect(err.code).toBe("23514");
    expect(err.message).toContain("reverted");
  });

  // 23. Fix 4: two-person review blocks self-verification when switch is on
  it("blocks self-verification when two-person review is required", async () => {
    await db.query("select public.set_platform_setting('review.require_two_person', 'true'::jsonb, $1)", [admin]);
    const { rows: dRows } = await db.query<{ add_sso_domain: string }>(
      "select public.add_sso_domain($1, $2, 'twoperson.test', $3, 'viewer')",
      [admin, orgId, SSO_PROVIDER],
    );
    const domainId = dRows[0].add_sso_domain;
    // admin created it and tries to verify it -> should be refused
    const err = await expectSqlError(db.query(
      "select public.verify_sso_domain($1, $2, 'admin_attestation', 'Self test blocked')",
      [admin, domainId],
    ));
    expect(err.code).toBe("42501");
    expect(err.message).toContain("Two-person review");
    // Reset
    await db.query("select public.set_platform_setting('review.require_two_person', 'false'::jsonb, $1)", [admin]);
  });

  // 24. Fix 4: two-person review allows verification by a different admin
  it("allows verification by a different admin when two-person review is on", async () => {
    const admin2 = await createUser(db, { admin: true });
    await db.query("select public.set_platform_setting('review.require_two_person', 'true'::jsonb, $1)", [admin]);
    const { rows: dRows } = await db.query<{ add_sso_domain: string }>(
      "select public.add_sso_domain($1, $2, 'twoperson-ok.test', $3, 'viewer')",
      [admin, orgId, SSO_PROVIDER],
    );
    const domainId = dRows[0].add_sso_domain;
    // Different admin verifies -> should succeed
    await db.query(
      "select public.verify_sso_domain($1, $2, 'admin_attestation', 'Second admin')",
      [admin2, domainId],
    );
    const { rows } = await db.query<{ verified: boolean; self_verified: boolean }>(
      "select verified, self_verified from public.organisation_sso_domains where id = $1",
      [domainId],
    );
    expect(rows[0].verified).toBe(true);
    expect(rows[0].self_verified).toBe(false);
    await db.query("select public.set_platform_setting('review.require_two_person', 'false'::jsonb, $1)", [admin]);
  });

  // 25. Fix 3: verify_sso_domain rejects blank method/evidence
  it("rejects blank method and evidence in verify_sso_domain", async () => {
    const { rows: dRows } = await db.query<{ add_sso_domain: string }>(
      "select public.add_sso_domain($1, $2, 'blank-verify.test', $3, 'viewer')",
      [admin, orgId, SSO_PROVIDER],
    );
    const domainId = dRows[0].add_sso_domain;
    const errBlankMethod = await expectSqlError(db.query(
      "select public.verify_sso_domain($1, $2, '', 'evidence')",
      [admin, domainId],
    ));
    expect(errBlankMethod.code).toBe("22023");
    const errBlankEvidence = await expectSqlError(db.query(
      "select public.verify_sso_domain($1, $2, 'admin_attestation', '')",
      [admin, domainId],
    ));
    expect(errBlankEvidence.code).toBe("22023");
  });

  // 26. Fix 3: revoke_sso_domain rejects blank reason
  it("rejects blank reason in revoke_sso_domain", async () => {
    const { rows: dRows } = await db.query<{ add_sso_domain: string }>(
      "select public.add_sso_domain($1, $2, 'blank-revoke.test', $3, 'viewer')",
      [admin, orgId, SSO_PROVIDER],
    );
    const domainId = dRows[0].add_sso_domain;
    await db.query("select public.verify_sso_domain($1, $2, 'admin_attestation', 'test')", [admin, domainId]);
    const err = await expectSqlError(db.query(
      "select public.revoke_sso_domain($1, $2, '')",
      [admin, domainId],
    ));
    expect(err.code).toBe("22023");
  });

  // 27. manage_organisation_member removal produces exactly one audit row (no duplicate from trigger)
  it("does not duplicate audit row when manage_organisation_member removes a member", async () => {
    const member = await createUser(db);
    await db.query("select public.manage_organisation_member($1, $2, $3, 'add', 'viewer')", [admin, orgId, member]);
    await db.query("select public.manage_organisation_member($1, $2, $3, 'remove', null)", [admin, orgId, member]);
    const { rows } = await db.query(
      "select * from public.audit_logs where subject_user_id = $1 and action = 'organisation.member_removed'",
      [member],
    );
    expect(rows).toHaveLength(1);
    expect((rows[0] as { details: { source?: string } }).details.source).toBeUndefined();
  });

  // 28. verify_sso_domain rejects verification of a revoked domain
  it("blocks verification of a revoked domain", async () => {
    const { rows: dRows } = await db.query<{ add_sso_domain: string }>(
      "select public.add_sso_domain($1, $2, 'revoke-then-verify.test', $3, 'viewer')",
      [admin, orgId, SSO_PROVIDER],
    );
    const domainId = dRows[0].add_sso_domain;
    await db.query("select public.revoke_sso_domain($1, $2, 'Revoking before verify')", [admin, domainId]);
    const err = await expectSqlError(db.query(
      "select public.verify_sso_domain($1, $2, 'admin_attestation', 'Should fail')",
      [admin, domainId],
    ));
    expect(err.code).toBe("23514");
    expect(err.message).toContain("revoked");
  });

  it("allows the admin server to list domains without direct writes or anonymous reads", async () => {
    const { rows } = await db.query(`
      select has_table_privilege('service_role', 'public.organisation_sso_domains', 'SELECT') as readable,
             has_table_privilege('service_role', 'public.organisation_sso_domains', 'INSERT,UPDATE,DELETE,TRUNCATE') as writable,
             has_table_privilege('anon', 'public.organisation_sso_domains', 'SELECT') as exposed
    `);
    expect(rows).toEqual([{ readable: true, writable: false, exposed: false }]);
  });

  // 29. revoke_sso_domain rejects double-revocation with clear message
  it("blocks double revocation with a clear message", async () => {
    const { rows: dRows } = await db.query<{ add_sso_domain: string }>(
      "select public.add_sso_domain($1, $2, 'double-revoke.test', $3, 'viewer')",
      [admin, orgId, SSO_PROVIDER],
    );
    const domainId = dRows[0].add_sso_domain;
    await db.query("select public.verify_sso_domain($1, $2, 'admin_attestation', 'test')", [admin, domainId]);
    await db.query("select public.revoke_sso_domain($1, $2, 'First revocation')", [admin, domainId]);
    const err = await expectSqlError(db.query(
      "select public.revoke_sso_domain($1, $2, 'Second revocation attempt')",
      [admin, domainId],
    ));
    expect(err.code).toBe("23514");
    expect(err.message).toContain("already revoked");
  });
});
