import { parseMarketTime } from "@/lib/format";

export const CALENDAR_EVENT_TYPES = ["mpc", "nbs_release", "auction", "other"] as const;
export type CalendarEventType = (typeof CALENDAR_EVENT_TYPES)[number];
export const CALENDAR_EVENT_LABELS: Record<CalendarEventType, string> = {
  mpc: "Monetary Policy Committee",
  nbs_release: "NBS release",
  auction: "Auction",
  other: "Other economic event",
};

export interface CalendarEventInput {
  eventType: string;
  title: string;
  scheduledAt: string;
  sourceTitle: string;
  sourceUri: string;
  sourcePage?: string;
  sourceCheckedAt: string;
  notes?: string;
  correctionReason?: string;
}

export function validateCalendarEvent(input: CalendarEventInput) {
  if (!(CALENDAR_EVENT_TYPES as readonly string[]).includes(input.eventType)) return { ok: false as const, error: "Choose an event type." };
  if (!input.title.trim() || input.title.trim().length > 240) return { ok: false as const, error: "Give the event a title under 240 characters." };
  const scheduledAt = parseMarketTime(input.scheduledAt);
  if (!scheduledAt) return { ok: false as const, error: "Enter a valid scheduled date and time." };
  if (!input.sourceTitle.trim() || input.sourceTitle.trim().length > 240) return { ok: false as const, error: "Name the source." };
  let url: URL;
  try { url = new URL(input.sourceUri); } catch { return { ok: false as const, error: "Enter a valid source URL." }; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false as const, error: "The source URL must use HTTP or HTTPS." };
  const sourceCheckedAt = parseMarketTime(input.sourceCheckedAt);
  if (!sourceCheckedAt) return { ok: false as const, error: "Enter when the source was checked." };
  if (sourceCheckedAt.getTime() > Date.now() + 5 * 60_000) return { ok: false as const, error: "The source check time cannot be in the future." };
  const page = input.sourcePage?.trim() ?? "";
  if (page && (!/^\d{1,5}$/.test(page) || Number(page) < 1)) return { ok: false as const, error: "Source page must be a positive whole number." };
  if ((input.notes ?? "").length > 2000) return { ok: false as const, error: "Keep notes under 2,000 characters." };
  if ((input.correctionReason ?? "").length > 1000) return { ok: false as const, error: "Keep the correction reason under 1,000 characters." };
  return { ok: true as const, scheduledAtIso: scheduledAt.toISOString(), sourceCheckedAtIso: sourceCheckedAt.toISOString(), sourcePage: page ? Number(page) : null };
}
