import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDatabase, createUser, expectSqlError } from "./db";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
}, 180_000);

describe("organization team access", () => {
  it("creates a tenant with its first owner and an audit entry atomically", async () => {
    const admin = await createUser(db, { admin: true });
    const owner = await createUser(db);
    const { rows } = await db.query<{ create_organisation_with_owner: string }>(
      "select public.create_organisation_with_owner($1, 'Example Pensions', $2)", [admin, owner],
    );
    const organisation = rows[0].create_organisation_with_owner;
    const members = await db.query("select user_id, role from public.organisation_members where organisation_id = $1", [organisation]);
    expect(members.rows).toEqual([{ user_id: owner, role: "owner" }]);
    const audit = await db.query<{ action: string; details: { organisation_id: string; initial_role: string } }>(
      "select action, details from public.audit_logs where actor_user_id = $1", [admin],
    );
    expect(audit.rows[0]).toMatchObject({ action: "organisation.created", details: { organisation_id: organisation, initial_role: "owner" } });
  });

  it("rejects non-admin provisioning and direct membership writes, including for admins", async () => {
    const actor = await createUser(db);
    const target = await createUser(db);
    const nonAdmin = await expectSqlError(db.query(
      "select public.create_organisation_with_owner($1, 'No access', $2)", [actor, target],
    ));
    expect(nonAdmin.code).toBe("42501");

    const admin = await createUser(db, { admin: true });
    const { rows } = await db.query<{ create_organisation_with_owner: string }>(
      "select public.create_organisation_with_owner($1, 'Protected', $2)", [admin, admin],
    );
    const directWrite = await asUser(db, admin, () => expectSqlError(db.query(
      "insert into public.organisation_members(organisation_id,user_id,role) values ($1,$2,'admin')",
      [rows[0].create_organisation_with_owner, target],
    )));
    expect(directWrite.code).toBe("42501");
  });

  it("adds members and versions role changes in the audit log", async () => {
    const admin = await createUser(db, { admin: true });
    const owner = await createUser(db);
    const teammate = await createUser(db);
    const { rows } = await db.query<{ create_organisation_with_owner: string }>(
      "select public.create_organisation_with_owner($1, 'Audit trail', $2)", [admin, owner],
    );
    const organisation = rows[0].create_organisation_with_owner;
    await db.query("select public.manage_organisation_member($1,$2,$3,'add','viewer')", [admin, organisation, teammate]);
    await db.query("select public.manage_organisation_member($1,$2,$3,'set_role','analyst')", [admin, organisation, teammate]);
    const { rows: audit } = await db.query<{ action: string; details: { previous_role?: string; role?: string } }>(
      "select action, details from public.audit_logs where subject_user_id = $1 order by created_at, id", [teammate],
    );
    expect(audit.map((entry) => entry.action)).toEqual(["organisation.member_added", "organisation.member_role_changed"]);
    expect(audit[1].details).toMatchObject({ previous_role: "viewer", role: "analyst" });
  });

  it("keeps the last owner and refuses unknown operations or roles", async () => {
    const admin = await createUser(db, { admin: true });
    const owner = await createUser(db);
    const { rows } = await db.query<{ create_organisation_with_owner: string }>(
      "select public.create_organisation_with_owner($1, 'Owner guard', $2)", [admin, owner],
    );
    const organisation = rows[0].create_organisation_with_owner;
    const lastOwnerRemoval = await expectSqlError(db.query(
      "select public.manage_organisation_member($1,$2,$3,'remove',null)", [admin, organisation, owner],
    ));
    expect(lastOwnerRemoval.code).toBe("23514");
    const lastOwnerDemotion = await expectSqlError(db.query(
      "select public.manage_organisation_member($1,$2,$3,'set_role','admin')", [admin, organisation, owner],
    ));
    expect(lastOwnerDemotion.code).toBe("23514");
    const badRole = await expectSqlError(db.query(
      "select public.manage_organisation_member($1,$2,$3,'add','superuser')", [admin, organisation, owner],
    ));
    expect(badRole.code).toBe("22023");
    const missingRole = await expectSqlError(db.query(
      "select public.manage_organisation_member($1,$2,$3,'add',null)", [admin, organisation, owner],
    ));
    expect(missingRole.code).toBe("22023");
    const { rows: stillOwner } = await db.query("select user_id from public.organisation_members where organisation_id = $1", [organisation]);
    expect(stillOwner).toEqual([{ user_id: owner }]);
  });

  it("records removals rather than silently dropping access history", async () => {
    const admin = await createUser(db, { admin: true });
    const owner = await createUser(db);
    const teammate = await createUser(db);
    const { rows } = await db.query<{ create_organisation_with_owner: string }>(
      "select public.create_organisation_with_owner($1, 'Removal audit', $2)", [admin, owner],
    );
    const organisation = rows[0].create_organisation_with_owner;
    await db.query("select public.manage_organisation_member($1,$2,$3,'add','viewer')", [admin, organisation, teammate]);
    await db.query("select public.manage_organisation_member($1,$2,$3,'remove',null)", [admin, organisation, teammate]);
    const { rows: membership } = await db.query("select user_id from public.organisation_members where organisation_id = $1 and user_id = $2", [organisation, teammate]);
    const { rows: audit } = await db.query<{ action: string; details: { previous_role: string } }>(
      "select action, details from public.audit_logs where subject_user_id = $1 order by created_at, id", [teammate],
    );
    expect(membership).toEqual([]);
    // Both rows can share a created_at millisecond and ids are random, so their
    // order is not guaranteed. Check that each event is kept, not which sorts last.
    expect(audit.map((row) => row.action).sort()).toEqual(["organisation.member_added", "organisation.member_removed"]);
    expect(audit.find((row) => row.action === "organisation.member_removed")).toMatchObject({ details: { previous_role: "viewer" } });
  });
});
