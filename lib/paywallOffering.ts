import Purchases, { type PurchasesOffering } from "react-native-purchases";

/**
 * The offering a paywall placement shows: what RC Targeting maps the
 * placement to, else the project's current offering.
 *
 * The paywall and the post-purchase welcome both call this, so the welcome
 * reads its wording from the same offering the person bought from. The SDK
 * caches offerings, so the second call is local.
 *
 * @param placement placement id from the route, e.g. "wishes_limit_reached"
 * @returns null when RC has no current offering
 */
export async function resolvePaywallOffering(
  placement: string | undefined,
): Promise<PurchasesOffering | null> {
  const forPlacement = placement
    ? await Purchases.getCurrentOfferingForPlacement(placement)
    : null;
  if (forPlacement) return forPlacement;
  const offerings = await Purchases.getOfferings();
  return offerings.current;
}
