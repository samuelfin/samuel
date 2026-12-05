import { describe, expect, it } from "vitest";
import { verificationIsCurrent } from "./verification";

/**
 * The desk and the publish gate must agree. The gate reads a verification as
 * standing only while the ticker the verifier named is still the live one.
 */
describe("verificationIsCurrent", () => {
  it("is current while the named ticker is the live one", () => {
    expect(verificationIsCurrent("2026-12-03T10:00:00Z", "EXCEM", "EXCEM")).toBe(true);
  });

  it("is not current once the live ticker has moved", () => {
    expect(verificationIsCurrent("2026-12-03T10:00:00Z", "EXCEM", "EXCEMN")).toBe(false);
  });

  it("treats 'no ticker then, no ticker now' as current, and a first ticker as a change", () => {
    expect(verificationIsCurrent("2026-12-03T10:00:00Z", null, null)).toBe(true);
    expect(verificationIsCurrent("2026-12-03T10:00:00Z", null, "EXCEM")).toBe(false);
    expect(verificationIsCurrent("2026-12-03T10:00:00Z", "EXCEM", null)).toBe(false);
  });

  it("is never current for an instrument that was not verified", () => {
    expect(verificationIsCurrent(null, null, null)).toBe(false);
    expect(verificationIsCurrent(null, "EXCEM", "EXCEM")).toBe(false);
  });
});
