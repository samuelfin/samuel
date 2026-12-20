import "server-only";
import { redirect } from "next/navigation";
import { requireUser, type SessionUser } from "@/lib/auth/session";
import { getStaffRoles } from "@/lib/auth/staff";
import { isTerminalPermitted } from "@/lib/auth/terminal-access-policy";

/**
 * Guard for every terminal page, layout and server action. Signed-out visitors go
 * to sign-in; signed-in readers without a staff role go back to the public site.
 *
 * Server actions are reachable by direct POST whatever the layout did, so each
 * terminal action calls this itself rather than relying on the layout.
 *
 * Staff MFA is not enforced here: the MFA setup page lives inside the terminal,
 * and enforcing it in the layout would send staff round in a loop. Staff pages and
 * actions enforce it through requireStaffRole.
 */
export async function requireTerminalUser(): Promise<SessionUser> {
  const user = await requireUser();
  const roles = user.mode === "authenticated" ? await getStaffRoles() : [];
  const permitted = isTerminalPermitted({
    mode: user.mode,
    isPlatformAdmin: user.isPlatformAdmin,
    staffRoleCount: roles.length,
  });
  if (!permitted) redirect("/");
  return user;
}
