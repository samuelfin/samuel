"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformAdmin } from "@/lib/supabase/require-platform-admin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLES = new Set(["owner", "admin", "analyst", "viewer"]);
const SSO_DEFAULT_ROLES = new Set(["viewer", "analyst"]);
const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
const VERIFICATION_METHODS = new Set(["dns_txt", "admin_attestation", "document_review"]);

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function createOrganisationAction(form: FormData) {
  const actor = await requirePlatformAdmin();
  const admin = createAdminClient();
  if (!admin) redirect("/admin/organisations?status=missing-secret");

  const name = field(form, "name");
  const firstOwner = field(form, "firstOwner");
  if (name.length < 1 || name.length > 160 || !UUID.test(firstOwner)) {
    redirect("/admin/organisations?status=invalid-input");
  }

  const { error } = await admin.rpc("create_organisation_with_owner", {
    p_actor: actor.userId,
    p_name: name,
    p_first_owner: firstOwner,
  });
  if (error) redirect("/admin/organisations?status=create-failed");
  revalidatePath("/admin/organisations");
  revalidatePath("/admin");
  redirect("/admin/organisations?status=created");
}

export async function manageOrganisationMemberAction(form: FormData) {
  const actor = await requirePlatformAdmin();
  const admin = createAdminClient();
  if (!admin) redirect("/admin/organisations?status=missing-secret");

  const organisationId = field(form, "organisationId");
  const userId = field(form, "userId");
  const operation = field(form, "operation");
  const role = field(form, "role");
  if (!UUID.test(organisationId) || !UUID.test(userId) || !["add", "set_role", "remove"].includes(operation) ||
      (operation !== "remove" && !ROLES.has(role))) {
    redirect("/admin/organisations?status=invalid-input");
  }

  const { error } = await admin.rpc("manage_organisation_member", {
    p_actor: actor.userId,
    p_organisation: organisationId,
    p_target_user: userId,
    p_operation: operation,
    p_role: operation === "remove" ? null : role,
  });
  if (error) {
    const status = error.code === "23514" ? "owner-required" : operation === "add" ? "add-failed" : "change-failed";
    redirect(`/admin/organisations?status=${status}`);
  }
  revalidatePath("/admin/organisations");
  revalidatePath("/admin");
  redirect("/admin/organisations?status=updated");
}

export async function addSsoDomainAction(form: FormData) {
  const actor = await requirePlatformAdmin();
  const admin = createAdminClient();
  if (!admin) redirect("/admin/organisations?status=missing-secret");

  const organisationId = field(form, "organisationId");
  const domain = field(form, "domain").toLowerCase();
  const ssoProviderId = field(form, "ssoProviderId");
  const defaultRole = field(form, "defaultRole") || "viewer";
  if (!UUID.test(organisationId) || !DOMAIN_RE.test(domain) || ssoProviderId.length < 1 || !SSO_DEFAULT_ROLES.has(defaultRole)) {
    redirect("/admin/organisations?status=invalid-input");
  }

  const { error } = await admin.rpc("add_sso_domain", {
    p_actor: actor.userId,
    p_org: organisationId,
    p_domain: domain,
    p_sso_provider_id: ssoProviderId,
    p_default_role: defaultRole,
  });
  if (error) redirect("/admin/organisations?status=domain-add-failed");
  revalidatePath("/admin/organisations");
  redirect("/admin/organisations?status=domain-added");
}

export async function verifySsoDomainAction(form: FormData) {
  const actor = await requirePlatformAdmin();
  const admin = createAdminClient();
  if (!admin) redirect("/admin/organisations?status=missing-secret");

  const domainId = field(form, "domainId");
  const method = field(form, "method");
  const evidence = field(form, "evidence");
  if (!UUID.test(domainId) || !VERIFICATION_METHODS.has(method) || evidence.length < 1) {
    redirect("/admin/organisations?status=invalid-input");
  }

  const { error } = await admin.rpc("verify_sso_domain", {
    p_actor: actor.userId,
    p_domain_id: domainId,
    p_method: method,
    p_evidence: evidence,
  });
  if (error) {
    const status = error.code === "42501" ? "verify-two-person" : "verify-failed";
    redirect(`/admin/organisations?status=${status}`);
  }
  revalidatePath("/admin/organisations");
  redirect("/admin/organisations?status=domain-verified");
}

export async function revokeSsoDomainAction(form: FormData) {
  const actor = await requirePlatformAdmin();
  const admin = createAdminClient();
  if (!admin) redirect("/admin/organisations?status=missing-secret");

  const domainId = field(form, "domainId");
  const reason = field(form, "reason");
  if (!UUID.test(domainId) || reason.length < 1) {
    redirect("/admin/organisations?status=invalid-input");
  }

  const { error } = await admin.rpc("revoke_sso_domain", {
    p_actor: actor.userId,
    p_domain_id: domainId,
    p_reason: reason,
  });
  if (error) redirect("/admin/organisations?status=revoke-failed");
  revalidatePath("/admin/organisations");
  redirect("/admin/organisations?status=domain-revoked");
}
