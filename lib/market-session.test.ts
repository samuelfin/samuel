import { describe, expect, it } from "vitest";
import { ngxSessionState } from "./market-session";

// Times are given in UTC; Lagos is one hour ahead.
describe("ngxSessionState", () => {
  it("is open inside the weekday session", () => {
    expect(ngxSessionState(new Date("2026-12-14T09:00:00Z"))).toBe("open"); // Mon 10:00 WAT
    expect(ngxSessionState(new Date("2026-12-14T13:29:00Z"))).toBe("open"); // Mon 14:29 WAT
  });

  it("is closed before the open and from the close", () => {
    expect(ngxSessionState(new Date("2026-12-14T08:59:00Z"))).toBe("closed"); // 09:59 WAT
    expect(ngxSessionState(new Date("2026-12-14T13:30:00Z"))).toBe("closed"); // 14:30 WAT
  });

  it("is closed at weekends", () => {
    expect(ngxSessionState(new Date("2026-12-19T10:00:00Z"))).toBe("closed"); // Saturday
    expect(ngxSessionState(new Date("2026-12-20T10:00:00Z"))).toBe("closed"); // Sunday
  });

  it("uses Lagos time across the UTC day boundary", () => {
    // Friday 23:30 UTC is already Saturday 00:30 in Lagos.
    expect(ngxSessionState(new Date("2026-12-18T23:30:00Z"))).toBe("closed");
  });
});
