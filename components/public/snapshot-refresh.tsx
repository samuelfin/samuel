"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./freshness-badge.module.css";

export const CHECK_INTERVAL = 300_000;

export function SnapshotRefresh({ checked, failed }: { checked: number; failed: boolean }) {
  const router = useRouter();
  const [late, setLate] = useState<number>();
  useEffect(() => {
    let timeout: number;
    let last = checked;
    const check = () => {
      last = Date.now();
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => setLate(checked), 30_000);
      router.refresh();
    };
    const resume = () => {
      if (!document.hidden && Date.now() - last >= CHECK_INTERVAL) check();
    };
    const timer = window.setInterval(check, CHECK_INTERVAL);
    document.addEventListener("visibilitychange", resume);
    resume();
    return () => {
      window.clearTimeout(timeout);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [checked, router]);
  const time = new Date(checked).toLocaleString("en-GB", {
    timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit", day: "numeric", month: "short",
  });
  return <p role="status" className={styles.notice}>
    {failed || late === checked ? <strong>Update delayed · Some figures could not be checked.</strong> :
      <>SFI checked {time} WAT</>} · Checks every 5 minutes · Figures follow publisher release dates.
  </p>;
}
