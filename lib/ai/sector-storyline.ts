import "server-only";
import { requireStaffRole } from "@/lib/auth/staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAiModelAdapter } from "./adapter";
import { citationRow } from "./citations";
import { SECTOR_ID_PATTERN, STORYLINE_PROMPT_VERSION, draftStoryline, storylineQuestion } from "./storyline";
import type { AiEvidence, AiRunOutcome } from "./types";

const MESSAGES: Record<AiRunOutcome, string> = {
  answered: "Storyline drafted. It is waiting for an editor in AI briefing review.",
  abstained: "Not enough approved, AI-licensed evidence for this sector. Nothing was estimated.",
  provider_unavailable: "Eligible evidence was found, but the AI provider is not configured. No sector data was sent to an external model.",
  blocked: "This request was blocked.",
};

export interface StorylineRequestResult {
  runId: string;
  outcome: AiRunOutcome;
  message: string;
}

export async function requestSectorStoryline(rawSectorId: unknown): Promise<StorylineRequestResult> {
  const staff = await requireStaffRole(["analyst", "editor"]);
  if (typeof rawSectorId !== "string" || !SECTOR_ID_PATTERN.test(rawSectorId)) throw new Error("Choose a valid sector.");

  const admin = createAdminClient();
  if (!admin) throw new Error("AI audit storage is not configured. Storylines are unavailable.");

  const { data: sector, error: sectorError } = await admin.from("sectors").select("id,name").eq("id", rawSectorId).maybeSingle();
  if (sectorError) throw new Error("Could not load the sector.");
  if (!sector) throw new Error("Choose a valid sector.");

  // The database re-checks the staff role and the sector_storylines.enabled switch.
  const { data, error } = await admin.rpc("sector_storyline_evidence", {
    p_actor: staff.userId,
    p_sector: sector.id,
    result_limit: 24,
  });
  if (error?.code === "55000") throw new Error("Sector storylines are switched off.");
  if (error) throw new Error("Could not assemble approved evidence for this sector.");
  const evidence = (data ?? []) as AiEvidence[];

  const result = await draftStoryline({ sectorName: sector.name, evidence, adapter: getAiModelAdapter() });

  const { data: run, error: runError } = await admin.from("ai_runs").insert({
    user_id: staff.userId,
    question: storylineQuestion(sector.name),
    request_kind: "briefing",
    outcome: result.outcome,
    answer: result.answer,
    provider_id: result.providerId,
    model_version: result.modelVersion,
    prompt_version: STORYLINE_PROMPT_VERSION,
    uncertainty: result.uncertainty,
  }).select("id").single();
  if (runError || !run) throw new Error("Could not record this storyline request.");

  if (evidence.length > 0) {
    const { error: citationError } = await admin.from("ai_citations").insert(evidence.map((item) => citationRow(run.id, item)));
    if (citationError) throw new Error("Could not record evidence references for this storyline.");
  }

  if (result.outcome === "answered" && result.answer) {
    const { error: draftError } = await admin.from("ai_briefing_drafts").insert({
      run_id: run.id,
      created_by: staff.userId,
      title: `AI-generated ${sector.name} storyline draft`.slice(0, 200),
      body: result.answer,
      sector_id: sector.id,
      status: "pending_review",
    });
    if (draftError) throw new Error("Could not save the storyline for human review.");
  }

  return { runId: run.id, outcome: result.outcome, message: MESSAGES[result.outcome] };
}
