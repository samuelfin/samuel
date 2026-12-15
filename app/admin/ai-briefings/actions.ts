"use server";

import { requireStaffRole } from "@/lib/auth/staff";
import { createClient } from "@/lib/supabase/server";

export async function reviewAiBriefing(formData: FormData): Promise<void> {
  await requireStaffRole(["editor", "publisher"]);
  const draftId = formData.get("draftId");
  const decision = formData.get("decision");
  if (typeof draftId !== "string" || !/^[0-9a-f-]{36}$/i.test(draftId)) throw new Error("Invalid briefing draft.");
  if (decision !== "approved" && decision !== "rejected") throw new Error("Choose approve or reject.");
  const db = await createClient();
  const { error } = await db.rpc("review_ai_briefing_draft", { target_id: draftId, decision });
  if (error) throw new Error("Could not record the human review decision.");
}
