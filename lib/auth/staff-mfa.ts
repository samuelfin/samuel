import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isStaffMfaRequired, isStaffAalSatisfied } from "@/lib/auth/staff-mfa-policy";

export { isStaffMfaRequired } from "@/lib/auth/staff-mfa-policy";

/** Fail closed for staff routes when MFA enforcement is enabled. */
export async function requireStaffMfaIfEnabled(): Promise<void> {
  if (!isStaffMfaRequired()) return;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error || !isStaffAalSatisfied(data.currentLevel)) {
    redirect("/terminal/security/mfa?required=1");
  }
}
