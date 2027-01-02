/**
 * Where a new item stands after the server refused to create it for being
 * over a free-plan limit.
 *
 * - `none`: nothing blocked.
 * - `blocked`: the server said no; waiting for entitlements to catch up.
 * - `denied`: entitlements now agree the user is at the limit.
 */
export type QuotaBlockPhase = "none" | "blocked" | "denied";

/**
 * Advances the phase from the latest entitlement check.
 *
 * - `blocked` waits until entitlements report "not allowed". Until then the
 *   app's counts are stale, and saving again would just be refused again.
 * - `denied` → allowed means the user upgraded (or freed a slot), so the
 *   draft should be saved again.
 *
 * @param phase the current phase
 * @param allowed whether entitlements say the user can create one more
 * @returns the next phase, and whether to save the draft again now
 */
export function nextQuotaBlock(
  phase: QuotaBlockPhase,
  allowed: boolean,
): { phase: QuotaBlockPhase; resave: boolean } {
  if (phase === "blocked" && !allowed)
    return { phase: "denied", resave: false };
  if (phase === "denied" && allowed) return { phase: "none", resave: true };
  return { phase, resave: false };
}

/**
 * Whether a failed save is the one the pages answer with their upgrade
 * prompt and `markBlocked`. Storage refusals open a different prompt and
 * don't block the draft. Keep in step with the pages' autosave error effect.
 */
export function isNewItemRefusal(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { message } = error;
  return (
    (message.includes("quota") || message.includes("limit")) &&
    !message.toLowerCase().includes("storage")
  );
}
