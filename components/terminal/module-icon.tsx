/** Line icons for terminal modules, keyed by module code. Decorative: labels carry the meaning. */
const PATHS: Record<string, string> = {
  OVR: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z",
  MKT: "M4 19h16M6 16l4-5 3 3 5-7",
  EQS: "M5 20V10M10 20V5M15 20v-8M20 20v-5",
  CO: "M4 20h16M6 20V6l6-2v16M12 8h6v12M8 9h1M8 12h1M8 15h1M15 11h1M15 14h1",
  LD: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 6",
  ECO: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c2.5 2.7 2.5 15.3 0 18M12 3c-2.5 2.7-2.5 15.3 0 18",
  FI: "M4 7h16v10H4zM8 12h.01M16 12h.01M12 10v4",
  IPO: "M12 19V5M6 11l6-6 6 6M5 21h14",
  NEWS: "M5 5h11v14H6a1 1 0 0 1-1-1V5ZM16 9h3v9a1 1 0 0 1-2 0M8 9h5M8 12h5M8 15h3",
  RES: "M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 15h5M10 18h3",
  AI: "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z",
  METH: "M5 4h14v16H5zM8 8h8M8 12h3M13 12h3M8 16h3M13 16h3",
  WL: "M12 4l2.5 5 5.5.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.8z",
  ALRT: "M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0",
  RPT: "M12 4v11M7 10l5 5 5-5M5 20h14",
  API: "M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14",
  VAULT: "M4 7h16v13H4zM4 7l2-3h12l2 3M10 12h4",
  ADM: "M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4",
};

export function ModuleIcon({ code }: { code: string }) {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[code] ?? PATHS.OVR} />
    </svg>
  );
}
