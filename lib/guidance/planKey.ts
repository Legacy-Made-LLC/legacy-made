/**
 * Whether the plan on screen can be read on this device.
 *
 * Asks about the plan on screen, not the person's own: someone who was only
 * invited has no plan of their own, so `isReady` is never true for them and
 * they would never see a card.
 *
 * @param crypto the encryption state; null when it isn't available
 */
export function canReadPlanOnScreen(
  crypto: {
    isReady: boolean;
    isActivePlanReady: boolean;
    activeDEK: unknown;
  } | null,
): boolean {
  return crypto !== null && crypto.isActivePlanReady && !!crypto.activeDEK;
}
