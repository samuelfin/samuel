/** Keep MFA enforcement opt-in until the pilot staff are enrolled. */
export function isStaffMfaRequired(value = process.env.SFI_REQUIRE_STAFF_MFA): boolean {
  return value === "true";
}

/** A missing or unknown assurance level never satisfies the staff gate. */
export function isStaffAalSatisfied(currentLevel: string | null): boolean {
  return currentLevel === "aal2";
}
