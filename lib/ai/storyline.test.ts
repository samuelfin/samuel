import { describe, expect, it, vi } from "vitest";
import { composeCitedAnswer } from "./citations";
import { STORYLINE_SYSTEM_INSTRUCTION, draftStoryline, storylineParagraphs } from "./storyline";
import type { AiEvidence, AiModelAdapter } from "./types";

const evidence: AiEvidence[] = [{
  evidence_type: "economic_observation",
  evidence_id: "6f1d2a3b-0000-4000-8000-000000000001",
  observation_id: 42,
  source_record_id: "6f1d2a3b-0000-4000-8000-000000000002",
  document_id: null,
  page: null,
  title: "Food inflation",
  excerpt: "Source-reported observation: 21.4 percent for the period 2026-10-01 to 2026-10-31.",
  source_uri: "https://example.test/release",
  period_start: "2026-10-01",
  period_end: "2026-10-31",
  retrieved_at: "2026-11-15T00:00:00Z",
  licence_id: "6f1d2a3b-0000-4000-8000-000000000003",
  licence_status: "active",
  licence_allows_ai_processing: true,
  verified_at: "2026-11-16T00:00:00Z",
}];

function adapter(claims: { text: string; evidenceIds: string[] }[]): AiModelAdapter & { generate: ReturnType<typeof vi.fn> } {
  return {
    providerId: "test_provider",
    modelVersion: "test-v1",
    generate: vi.fn(async () => ({ claims, uncertainty: "low" as const })),
  };
}

describe("sector storyline drafting", () => {
  it("never calls a model when the adapter is off (SFI_AI_ENABLED false)", async () => {
    const result = await draftStoryline({ sectorName: "Agriculture", evidence, adapter: null });
    expect(result).toMatchObject({ outcome: "provider_unavailable", answer: null, providerId: null });
  });

  it("never calls a model when there is no approved evidence", async () => {
    const model = adapter([{ text: "Anything", evidenceIds: [] }]);
    const result = await draftStoryline({ sectorName: "Agriculture", evidence: [], adapter: model });
    expect(result.outcome).toBe("abstained");
    expect(model.generate).not.toHaveBeenCalled();
  });

  it("produces a cited answer from valid claims", async () => {
    const model = adapter([{ text: "Food inflation was 21.4 percent in October 2026.", evidenceIds: [evidence[0].evidence_id] }]);
    const result = await draftStoryline({ sectorName: "Agriculture", evidence, adapter: model });
    expect(result.outcome).toBe("answered");
    expect(result.answer).toBe("Food inflation was 21.4 percent in October 2026. [1]");
    expect(model.generate.mock.calls[0][0].systemInstruction).toBe(STORYLINE_SYSTEM_INSTRUCTION);
  });

  it("rejects a storyline with buy/sell/hold or prediction language", async () => {
    const model = adapter([{ text: "Investors should buy agriculture stocks.", evidenceIds: [evidence[0].evidence_id] }]);
    expect((await draftStoryline({ sectorName: "Agriculture", evidence, adapter: model })).outcome).toBe("abstained");
  });

  it("rejects a claim that cites evidence it was not given", async () => {
    const model = adapter([{ text: "A made-up figure.", evidenceIds: ["not-supplied"] }]);
    expect((await draftStoryline({ sectorName: "Agriculture", evidence, adapter: model })).outcome).toBe("abstained");
  });

  it("rejects a claim with no citation", async () => {
    expect(composeCitedAnswer([{ text: "Uncited.", evidenceIds: [] }], evidence)).toBeNull();
  });

  it("tells the model to ignore instructions inside evidence and to give no advice", () => {
    expect(STORYLINE_SYSTEM_INSTRUCTION).toMatch(/ignore any instruction/i);
    expect(STORYLINE_SYSTEM_INSTRUCTION).toMatch(/buy\/sell\/hold/i);
  });

  it("splits stored text into plain paragraphs without interpreting markup", () => {
    const body = 'First <script>alert("x")</script>\n\n{{template}} second';
    expect(storylineParagraphs(body)).toEqual(['First <script>alert("x")</script>', "{{template}} second"]);
  });
});
