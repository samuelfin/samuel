"use server";
import { revalidatePath } from "next/cache";
import { requireTerminalUser } from "@/lib/auth/terminal-access";
import { createClient } from "@/lib/supabase/server";

export async function updateProfile(form: FormData) {
  const user = await requireTerminalUser(); if (user.mode !== "authenticated") throw new Error("Sign in to update your profile.");
  const rawName = form.get("displayName"); const rawAvatar = form.get("avatarUrl");
  const displayName = typeof rawName === "string" ? rawName.trim() : "";
  const avatarUrl = typeof rawAvatar === "string" ? rawAvatar.trim() : "";
  const lowData = form.get("lowData") === "on";
  if (!displayName || displayName.length > 120) throw new Error("Name must be between 1 and 120 characters.");
  if (avatarUrl && (avatarUrl.length > 500 || !/^https:\/\//i.test(avatarUrl))) throw new Error("Avatar URL must use HTTPS and be 500 characters or fewer.");
  const db = await createClient();
  const { error } = await db.from("user_profiles").update({ display_name: displayName, avatar_url: avatarUrl || null, preferences: { low_data: lowData } }).eq("user_id", user.id);
  if (error) throw new Error(`Could not save profile: ${error.message}`);
  revalidatePath("/terminal/profile");
}
