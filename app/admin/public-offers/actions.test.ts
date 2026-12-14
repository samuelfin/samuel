import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const requireStaffRole = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/staff", () => ({
  requireStaffRole: (...args: unknown[]) => requireStaffRole(...args),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ rpc }),
}));

const ME = "79ce88a1-c175-47fa-ad36-e04b3e1d9509";
const CO = "80c5b13b-a8b1-4310-94e7-ad8ad7ab0a4b";
const DOC = "7b2395dc-91c4-402d-99ec-f368b891f956";
const SAVED = "11111111-1111-4111-8111-111111111111";

function form(fields: Record<string, string | string[]>) {
  const f = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    for (const item of [value].flat()) f.append(key, item);
  }
  return f;
}

const base: Record<string, string> = {
  companyId: CO,
  offerType: "ipo",
  securityType: "ordinary_shares",
  offerName: "Acme Corp IPO 2026",
  priceFixed: "10.50",
  priceCurrency: "NGN",
  documentId: DOC,
  sourcePage: "42",
};

beforeEach(() => {
  vi.clearAllMocks();
  requireStaffRole.mockResolvedValue({ userId: ME, role: "financial_analyst" });
  rpc.mockResolvedValue({ data: SAVED, error: null });
});

describe("recordOffer — precision", () => {
  it("passes a 17-digit unit count to SQL as the exact string, not Number()", async () => {
    const { recordOffer } = await import("./actions");
    const big = "12345678901234567";
    const f = form({ ...base, unitsOffered: big });
    await recordOffer({}, f);

    expect(rpc).toHaveBeenCalledOnce();
    const args = rpc.mock.calls[0][1];
    expect(args.p_units_offered).toBe(big);
  });

  it("passes a decimal price to SQL as the exact string, preserving trailing digits", async () => {
    const { recordOffer } = await import("./actions");
    const f = form({ ...base, priceFixed: "0.10" });
    await recordOffer({}, f);

    expect(rpc).toHaveBeenCalledOnce();
    const args = rpc.mock.calls[0][1];
    expect(args.p_price_fixed).toBe("0.10");
  });

  it("passes expected proceeds as exact strings", async () => {
    const { recordOffer } = await import("./actions");
    const f = form({
      ...base,
      expectedProceedsLow: "50000000000.99",
      expectedProceedsHigh: "75000000000.01",
      proceedsCurrency: "NGN",
    });
    await recordOffer({}, f);

    expect(rpc).toHaveBeenCalledOnce();
    const args = rpc.mock.calls[0][1];
    expect(args.p_expected_proceeds_low).toBe("50000000000.99");
    expect(args.p_expected_proceeds_high).toBe("75000000000.01");
  });

  it("rejects units exceeding 18 digits", async () => {
    const { recordOffer } = await import("./actions");
    const f = form({ ...base, unitsOffered: "1234567890123456789" });
    const result = await recordOffer({}, f);
    expect(result.error).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });
});
