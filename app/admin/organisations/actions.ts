"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformAdmin } from "@/lib/supabase/require-platform-admin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLES = new Set(["owner", "admin", "analyst", "viewer"]);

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
