/**
 * Who may open the Samuel Terminal. For now it is an internal tool: staff
 * (editors, analysts, fact-checkers, publishers, financial analysts) and platform
 * administrators. Readers with a free account use the public site.
 *
 * Paid-member access is a later product decision; when it arrives it belongs in
 * the entitlements layer and is added here as one more condition.
 */
export interface TerminalAccessFacts {
  mode: "authenticated" | "local_preview";
  isPlatformAdmin: boolean;
  staffRoleCount: number;
}

export function isTerminalPermitted(facts: TerminalAccessFacts): boolean {
  // Local preview exists only in development with no Supabase configured.
  if (facts.mode === "local_preview") return true;
  return facts.isPlatformAdmin || facts.staffRoleCount > 0;
}
