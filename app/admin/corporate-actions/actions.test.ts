import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const requireStaffRole = vi.fn();
let existingRows: Record<string, unknown>[] = [];

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/staff", () => ({
  requireStaffRole: (...args: unknown[]) => requireStaffRole(...args),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const chain: { select: () => unknown; eq: () => unknown; in: () => Promise<unknown> } = {
        select: () => chain,
        eq: () => chain,
        in: async () => ({ data: existingRows, error: null }),
      };
      return chain;
    },
    rpc,
  }),
}));

const ME = "79ce88a1-c175-47fa-ad36-e04b3e1d9509";
const INSTRUMENT = "80c5b13b-a8b1-4310-94e7-ad8ad7ab0a4b";
const DOC = "7b2395dc-91c4-402d-99ec-f368b891f956";
const ACTION = "661c3218-cbfa-4c67-902f-62cece43ef99";
const SAVED = "11111111-1111-4111-8111-111111111111";

function form(fields: Record<string, string | string[]>) {
  const f = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    for (const item of [value].flat()) f.append(key, item);
  }
  return f;
}

const dividend = {
  instrumentId: INSTRUMENT,
  actionType: "cash_dividend",
  dividendKind: "final",
  periodType: "FY",
  periodEnd: "2025-12-31",
  currency: "NGN",
  grossPerShare: "1.50",
  source: `document:${DOC}`,
  sourcePage: "4",
  "date:payment": "2026-05-20",
  "precision:payment": "day",
};

beforeEach(() => {
  rpc.mockReset();
  rpc.mockResolvedValue({ data: SAVED, error: null });
  requireStaffRole.mockReset();
  requireStaffRole.mockResolvedValue({
    userId: ME,
    email: "desk@example.test",
    name: "Desk",
    roles: ["financial_analyst"],
    isPlatformAdmin: false,
  });
  existingRows = [];
});

const { recordAction, reviewAction, withdrawAction } = await import("./actions");

describe("recordAction", () => {
  it("refuses a caller who may not enter figures", async () => {
    requireStaffRole.mockRejectedValueOnce(new Error("NEXT_REDIRECT"));
    await expect(recordAction({}, form(dividend))).rejects.toThrow("NEXT_REDIRECT");
    expect(requireStaffRole).toHaveBeenCalledWith(["financial_analyst"]);
    expect(rpc).not.toHaveBeenCalled();

    rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "Actor may not enter financial figures" } });
    expect((await recordAction({}, form(dividend))).error).toBe(
      "You may not record, review or withdraw corporate actions.",
    );
  });

  it("passes a valid entry to record_corporate_action and returns its id", async () => {
    const result = await recordAction({}, form(dividend));
    expect(result.error).toBeUndefined();
    expect(result.actionId).toBe(SAVED);

    const [name, args] = rpc.mock.calls[0];
    expect(name).toBe("record_corporate_action");
    expect(args).toMatchObject({
      actor_user: ME,
      p_instrument_id: INSTRUMENT,
      p_action_type: "cash_dividend",
      p_dividend_kind: "final",
      p_period_type: "FY",
      p_period_end: "2025-12-31",
      p_currency: "NGN",
      p_gross_per_share: "1.50",
      p_ratio_new: null,
      p_dates: { payment: { on: "2026-05-20", precision: "day" } },
      p_document_id: DOC,
      p_source_page: 4,
      p_announcement_id: null,
      p_supersedes_id: null,
      p_changed_fields: null,
    });
    expect(Object.keys(args).some((key) => /review|approv/.test(key))).toBe(false);
  });

  it("returns validation errors without calling the database", async () => {
    expect((await recordAction({}, form({ ...dividend, grossPerShare: "1.5abc" }))).error).toMatch(
      /gross per share must be a number/,
    );
    expect((await recordAction({}, form({ ...dividend, dividendKind: "" }))).error).toMatch(/dividendKind/);
    expect((await recordAction({}, form({ ...dividend, source: "" }))).error).toMatch(/Cite the notice/);
    expect((await recordAction({}, form({ ...dividend, sourcePage: "" }))).error).toMatch(/page/);
    expect(
      (
        await recordAction(
          {},
          form({ ...dividend, actionType: "bonus_issue", dividendKind: "", ratioNew: "1.5", ratioPerExisting: "4" }),
        )
      ).error,
    ).toMatch(/whole number/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("requires a reason and changed fields when superseding", async () => {
    const correction = { ...dividend, supersedesId: ACTION, grossPerShare: "1.60" };

    expect((await recordAction({}, form({ ...correction, changedFields: "gross_per_share" }))).error).toMatch(/reason/);
    expect(
      (await recordAction({}, form({ ...correction, correctionReason: "The issuer corrected the amount." }))).error,
    ).toMatch(/changed field/);
    expect(
      (await recordAction({}, form({ ...correction, correctionReason: "Moved.", changedFields: "instrument_id" }))).error,
    ).toMatch(/Not a field a correction can declare/);
    expect(rpc).not.toHaveBeenCalled();

    const ok = await recordAction(
      {},
      form({ ...correction, changedFields: ["gross_per_share"], correctionReason: "The issuer corrected the amount." }),
    );
    expect(ok.error).toBeUndefined();
    expect(rpc.mock.calls[0][1]).toMatchObject({
      p_supersedes_id: ACTION,
      p_changed_fields: ["gross_per_share"],
      p_correction_reason: "The issuer corrected the amount.",
      p_gross_per_share: "1.60",
    });
  });

  it("warns, without refusing, when a matching action already exists on that instrument", async () => {
    existingRows = [
      {
        root_action_id: ACTION,
        review_status: "approved",
        instrument_id: INSTRUMENT,
        action_type: "cash_dividend",
        dividend_kind: "final",
        period_type: "FY",
        period_end: "2025-12-31",
      },
    ];
    const result = await recordAction({}, form(dividend));
    expect(result.error).toBeUndefined();
    expect(result.warning).toMatch(/already exists/);
    expect(rpc).toHaveBeenCalledWith("record_corporate_action", expect.anything());

    existingRows = [{ ...existingRows[0], dividend_kind: "interim" }];
    expect((await recordAction({}, form(dividend))).warning).toBeUndefined();
  });
});

describe("reviewAction", () => {
  it("approves or rejects through review_corporate_action, and a rejection needs a reason", async () => {
    expect((await reviewAction({}, form({ actionId: ACTION, decision: "rejected" }))).error).toMatch(/Say why/);
    expect(rpc).not.toHaveBeenCalled();

    await reviewAction({}, form({ actionId: ACTION, decision: "approved" }));
    expect(rpc).toHaveBeenCalledWith("review_corporate_action", {
      target_action: ACTION,
      actor_user: ME,
      p_decision: "approved",
      p_reason: null,
    });
  });
});

describe("withdrawAction", () => {
  it("requires a reason to withdraw, and surfaces the two-person refusal", async () => {
    expect((await withdrawAction({}, form({ actionId: ACTION, reason: "" }))).error).toMatch(/Say why/);
    expect(rpc).not.toHaveBeenCalled();

    rpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: "42501",
        message: "Someone other than the person who recorded or approved this corporate action must withdraw it",
      },
    });
    const refused = await withdrawAction({}, form({ actionId: ACTION, reason: "Entered against the wrong notice." }));
    expect(refused.error).toBe(
      "Someone other than the person who recorded or approved this corporate action must withdraw it.",
    );
    expect(rpc).toHaveBeenCalledWith("withdraw_corporate_action", {
      target_action: ACTION,
      actor_user: ME,
      p_reason: "Entered against the wrong notice.",
    });
  });
});
