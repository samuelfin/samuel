import type { ReactNode } from "react";
import { requireTerminalUser } from "@/lib/auth/terminal-access";
import { TerminalShell } from "@/components/terminal/terminal-shell";
import { getUserTier } from "@/lib/entitlements/check";

/**
 * Shared terminal frame. The layout fetches the user for the shell UI; each page's
 * data services re-verify the session (layouts don't re-run on client navigation).
 */
export default async function TerminalLayout({ children }: { children: ReactNode }) {
  const user = await requireTerminalUser();
  const tier = user.mode === "authenticated" ? await getUserTier() : "free";
  return <TerminalShell user={user} tier={tier}>{children}</TerminalShell>;
}
