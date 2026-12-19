/**
 * Whether the NGX regular trading session is running, by the published weekday
 * schedule. Lagos time is West Africa Time, UTC+1, with no daylight saving.
 *
 * This is a schedule, not a feed: it does not know exchange holidays or
 * unscheduled halts, and the interface says so. The hours below must be
 * confirmed against NGX's own published trading schedule before launch.
 */
export const NGX_SESSION = {
  openMinute: 10 * 60, // 10:00 WAT
  closeMinute: 14 * 60 + 30, // 14:30 WAT
  label: "10:00–14:30 WAT, Monday to Friday",
} as const;

export type SessionState = "open" | "closed";

const WAT_OFFSET_MINUTES = 60;

export function ngxSessionState(at: Date): SessionState {
  const lagos = new Date(at.getTime() + WAT_OFFSET_MINUTES * 60_000);
  const day = lagos.getUTCDay();
  if (day === 0 || day === 6) return "closed";
  const minute = lagos.getUTCHours() * 60 + lagos.getUTCMinutes();
  return minute >= NGX_SESSION.openMinute && minute < NGX_SESSION.closeMinute ? "open" : "closed";
}
