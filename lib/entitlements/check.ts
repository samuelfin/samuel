import "server-only";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import type { EntitlementFeature } from "./types";

export async function getUserTier(): Promise<string> {
  const user = await requireUser();
  if (user.mode !== "authenticated") return "free";
  const db = await createClient();
  const { data, error } = await db.rpc("user_tier", { uid: user.id });
  if (error) throw new Error(`Could not load account tier: ${error.message}`);
  return typeof data === "string" ? data : "free";
}

export async function getEntitlementQuota(feature: EntitlementFeature): Promise<number | null> {
  const user = await requireUser();
  if (user.mode !== "authenticated") return feature === "exports" ? 0 : null;
  const db = await createClient();
  const { data, error } = await db.rpc("entitlement_quota", { uid: user.id, feat: feature });
  if (error) throw new Error(`Could not load ${feature} entitlement: ${error.message}`);
  return typeof data === "number" ? data : null;
}

export async function checkEntitlement(feature: EntitlementFeature): Promise<boolean> {
  const user = await requireUser();
  if (user.mode !== "authenticated") return feature !== "exports";
  const db = await createClient();
  const { data, error } = await db.rpc("check_entitlement", { uid: user.id, feat: feature });
  if (error) throw new Error(`Could not check ${feature} entitlement: ${error.message}`);
  return data === true;
}
