import { FRESHNESS_MEANING, type FreshnessStatus } from "@/lib/indicator-display";
import styles from "./freshness-badge.module.css";

const TONE: Record<FreshnessStatus, string> = {
  "Current": styles.current, "Update due": styles.due, "Delayed": styles.delayed,
  "Historical": styles.historical, "Pending verification": styles.pending, "Under review": styles.review,
  "Temporarily unavailable": styles.pending,
};

/** The colour repeats what the words say, so it is never the only signal. */
export function FreshnessBadge({ status }: { status: FreshnessStatus }) {
  return <span className={styles.badge} title={FRESHNESS_MEANING[status]}>
    <span className={styles.dot + " " + TONE[status]} aria-hidden="true" />{status}
  </span>;
}

export function FreshnessKey() {
  return <ul className={styles.key} aria-label="What each status means">
    {(Object.keys(FRESHNESS_MEANING) as FreshnessStatus[]).map(status =>
      <li key={status}><FreshnessBadge status={status} /><span>{FRESHNESS_MEANING[status]}</span></li>)}
  </ul>;
}
