"use server";

import { askAiAssistant } from "@/lib/ai/assistant";
import type { AiAnswer } from "@/lib/ai/types";
import { requireTerminalUser } from "@/lib/auth/terminal-access";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export interface AiActionState {
  result: AiAnswer | null;
  error: string | null;
}

export async function submitAiFeedback(formData: FormData): Promise<void> {
  const user = await requireTerminalUser();
  if (user.mode !== "authenticated") throw new Error("Sign in to send feedback.");
  const runId = formData.get("runId");
  const rating = formData.get("rating");
  const noteValue = formData.get("note");
  const note = typeof noteValue === "string" ? noteValue.trim() : "";
  if (typeof runId !== "string" || !/^[0-9a-f-]{36}$/i.test(runId)) throw new Error("Invalid research request.");
  if (rating !== "helpful" && rating !== "not_helpful" && rating !== "incorrect_citation" && rating !== "missing_evidence") throw new Error("Choose a feedback option.");
  if (note.length > 1000) throw new Error("Feedback must be 1000 characters or fewer.");
  const db = await createClient();
  const { data: run, error } = await db.from("ai_runs").select("id").eq("id", runId).eq("user_id", user.id).maybeSingle();
  if (error || !run) throw new Error("That research request was not found.");
  const auditDb = createAdminClient();
  if (!auditDb) throw new Error("Feedback storage is not configured.");
  const { error: insertError } = await auditDb.from("ai_feedback").insert({ run_id: runId, user_id: user.id, rating, note: note || null });
  if (insertError) throw new Error("Could not save feedback.");
}

export async function askAiAction(_previous: AiActionState, formData: FormData): Promise<AiActionState> {
  const user = await requireTerminalUser();
  if (user.mode !== "authenticated") return { result: null, error: "Sign in to use the research assistant." };
  try {
    const result = await askAiAssistant(formData.get("question"));
    return { result, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const safeMessages = [
      "The research assistant is not included in this account.",
      "Enter a question of at least three characters.",
      "Could not retrieve eligible evidence. Please try again later.",
      "AI audit storage is not configured. The assistant is unavailable.",
      "Could not record this research request.",
      "Could not record evidence references for this request.",
      "Could not save the briefing for human review.",
    ];
    return { result: null, error: safeMessages.includes(message) ? message : "The request could not be completed. Please try again." };
  }
}
