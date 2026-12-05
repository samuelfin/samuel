/**
 * Whether an instrument's recorded verification still stands.
 *
 * Pure, and the same test the publish gate applies in SQL
 * (corporate_action_is_published): the verification stands only while the ticker
 * the verifier named is still the live one. `is not distinct from` semantics, so
 * "no ticker then, no ticker now" matches and a first ticker added later does not.
 * The desk reads this so it never says "Verified" about something the gate
 * refuses.
 */
export function verificationIsCurrent(
  verifiedAt: string | null,
  verifiedSymbol: string | null,
  liveSymbol: string | null,
): boolean {
  return verifiedAt !== null && verifiedSymbol === liveSymbol;
}
