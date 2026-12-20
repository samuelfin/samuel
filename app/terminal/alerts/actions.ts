"use server";
import { revalidatePath } from "next/cache";
import { requireTerminalUser } from "@/lib/auth/terminal-access";
import { createClient } from "@/lib/supabase/server";
function field(form: FormData, key: string): string { const value = form.get(key); return typeof value === "string" ? value.trim() : ""; }
function uuid(input: string): boolean { return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input); }
async function signedIn() { const user = await requireTerminalUser(); if (user.mode !== "authenticated") throw new Error("Sign in to manage alerts."); return user; }
export async function createAlert(form: FormData) {
  const user = await signedIn(); const alertType = field(form, "alertType"); const targetId = field(form, "targetId");
  const conditionType = field(form, "conditionType"); const amount = field(form, "amount");
  if (!["announcement", "filing", "corporate_action", "ipo"].includes(alertType)) throw new Error("Choose a supported alert type.");
  if (!uuid(targetId)) throw new Error("Choose a valid company.");
  if (!["above", "below", "new_item"].includes(conditionType)) throw new Error("Choose a valid alert condition.");
  let condition: Record<string, string | number> = { type: conditionType };
  if (conditionType !== "new_item") { const parsed = Number(amount); if (!Number.isFinite(parsed) || parsed <= 0) throw new Error("Enter a positive threshold."); condition = { type: conditionType, value: parsed }; }
  const db = await createClient();
  const { data: company, error: companyError } = await db.from("companies").select("name").eq("id", targetId).eq("review_status", "approved").maybeSingle();
  if (companyError || !company) throw new Error("Choose an approved company.");
  const { error } = await db.from("alerts").insert({ user_id: user.id, alert_type: alertType, target_type: "company", target_id: targetId, target_name: company.name, condition, is_active: true });
  if (error) throw new Error(error.message); revalidatePath("/terminal/alerts");
}
export async function toggleAlert(form: FormData) {
  await signedIn(); const id = field(form, "alertId"); const active = field(form, "active");
  if (!uuid(id) || !["true", "false"].includes(active)) throw new Error("Invalid alert update.");
  const db = await createClient(); const { error } = await db.from("alerts").update({ is_active: active === "true" }).eq("id", id);
  if (error) throw new Error(error.message); revalidatePath("/terminal/alerts");
}
export async function deleteAlert(form: FormData) {
  await signedIn(); const id = field(form, "alertId"); if (!uuid(id)) throw new Error("Invalid alert.");
  const db = await createClient(); const { error } = await db.from("alerts").delete().eq("id", id);
  if (error) throw new Error(error.message); revalidatePath("/terminal/alerts");
}
