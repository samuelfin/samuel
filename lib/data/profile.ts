import "server-only";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export async function getUserProfile() {
  const user = await requireUser();
  if (user.mode !== "authenticated") return { displayName: user.name, avatarUrl: null, lowData: false };
  const db = await createClient();
  const { data, error } = await db.from("user_profiles").select("display_name,avatar_url,preferences").eq("user_id", user.id).maybeSingle();
  if (error) throw new Error(`Could not load profile: ${error.message}`);
  const preferences = data?.preferences && typeof data.preferences === "object" ? data.preferences as Record<string, unknown> : {};
  return { displayName: data?.display_name || user.name, avatarUrl: data?.avatar_url ?? null, lowData: preferences.low_data === true };
}
