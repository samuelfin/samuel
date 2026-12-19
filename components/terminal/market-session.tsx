"use client";

import { useSyncExternalStore } from "react";
import { NGX_SESSION, ngxSessionState, type SessionState } from "@/lib/market-session";

function subscribe(onChange: () => void) {
  const id = window.setInterval(onChange, 30_000);
  return () => window.clearInterval(id);
}

const getSnapshot = (): SessionState => ngxSessionState(new Date());
const getServerSnapshot = (): SessionState | null => null;

/** Green while the NGX weekday session is running by schedule, red outside it. */
export function MarketSession() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const title = `NGX regular session by schedule: ${NGX_SESSION.label}. Exchange holidays and halts are not checked.`;
  if (state === null) {
    return <span className="session-pill" title={title}><i aria-hidden="true" />NGX</span>;
  }
  return (
    <span className={`session-pill is-${state}`} title={title}>
      <i aria-hidden="true" />
      NGX {state === "open" ? "open" : "closed"}
    </span>
  );
}
