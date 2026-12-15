import { describe, expect, it } from "vitest";
import { validateCalendarEvent } from "./validation";

const valid = {
  eventType: "mpc", title: "MPC meeting", scheduledAt: "2026-12-15T10:00",
  sourceTitle: "Central Bank notice", sourceUri: "https://cbn.gov.ng/notice",
  sourceCheckedAt: "2026-12-14T10:00", sourcePage: "2",
};

describe("economic calendar event validation", () => {
  it("accepts a sourced event and normalizes its schedule", () => {
    const result = validateCalendarEvent(valid);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.sourcePage).toBe(2);
  });
  it("rejects unsupported event types and invalid source schemes", () => {
    expect(validateCalendarEvent({ ...valid, eventType: "prediction" }).ok).toBe(false);
    expect(validateCalendarEvent({ ...valid, sourceUri: "javascript:alert(1)" }).ok).toBe(false);
  });
  it("requires a source check time and positive page number", () => {
    expect(validateCalendarEvent({ ...valid, sourceCheckedAt: "" }).ok).toBe(false);
    expect(validateCalendarEvent({ ...valid, sourcePage: "0" }).ok).toBe(false);
    expect(validateCalendarEvent({ ...valid, sourceCheckedAt: "2035-01-01T10:00" }).ok).toBe(false);
  });
});
