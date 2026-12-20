"use server";

import { revalidatePath } from "next/cache";
import { requireTerminalUser } from "@/lib/auth/terminal-access";
import { createClient } from "@/lib/supabase/server";
import { issueApiKey } from "@/lib/api/data-api";

export type KeyActionState = { error?: string; secret?: string; success?: string };

export async function createKeyAction(_prev: KeyActionState, formData: FormData): Promise<KeyActionState> {
  const user = await requireTerminalUser();
  if (user.mode !== "authenticated") return { error: "Sign in with Supabase to manage API keys." };
  const organisationId = String(formData.get("organisation_id") ?? "");
  const label = String(formData.get("label") ?? "").trim();
  const scopes = formData.getAll("scopes").map(String);
  if (!organisationId || !label || !scopes.length) return { error: "Choose an organisation, label, and at least one scope." };
  const db = await createClient();
  const issued = issueApiKey();
  const { error } = await db.rpc("create_api_key", {
    target_organisation: organisationId, p_label: label, p_key_prefix: issued.prefix,
    p_key_hash: issued.hash, p_scopes: scopes, p_rate_limit: 60,
  });
  if (error) return { error: error.code === "42501" ? "Only organisation owners or admins can create keys; API access must be enabled." : "The key could not be created. Check the selected organisation and scopes." };
  revalidatePath("/terminal/api-keys");
  return {
    secret: issued.secret,
    success: "Copy this key now. It will not be shown again.",
  };
}

export async function revokeKeyAction(formData: FormData): Promise<void> {
  const user = await requireTerminalUser();
  if (user.mode !== "authenticated") throw new Error("Sign in to manage API keys.");
  const db = await createClient();
  const keyId = String(formData.get("key_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(keyId)) throw new Error("Invalid key.");
  const { error } = await db.rpc("revoke_api_key", { target_id: keyId });
  if (error) throw new Error(error.code === "42501" ? "You are not authorised to revoke this key." : "The key could not be revoked.");
  revalidatePath("/terminal/api-keys");
}
