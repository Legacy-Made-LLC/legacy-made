import type { QuotaFeature } from "@/api/types";
import { type FeatureCopy, formatLimit, type PlanLimits } from "@/lib/paywall";

/** Features every paywall compares, in display order, with their names. */
const COMPARED: { feature: QuotaFeature; label: string }[] = [
  { feature: "entries", label: "Important information items" },
  { feature: "wishes", label: "Wishes & guidance pages" },
  { feature: "legacy_messages", label: "Legacy messages" },
  { feature: "trusted_contacts", label: "Trusted contacts" },
  { feature: "storage_mb", label: "Document & media storage" },
];

/** Label for the row that compares how many plans each tier includes. */
const PLANS_LABEL = "Plans";

export interface ComparisonRow {
  label: string;
  free: string;
  individual: string;
}

/**
 * How many plans a tier includes, as paywall copy.
 * @param extraPlans the tier's `family_profiles` quota, which counts plans
 *   beyond the account's first; -1 for unlimited
 * @returns e.g. "1" for a quota of 0, "3" for 2, "Unlimited"
 */
export function formatPlansIncluded(extraPlans: number): string {
  return extraPlans < 0 ? "Unlimited" : String(extraPlans + 1);
}

/**
 * "Up to 3 plans" / "Unlimited plans" / "1 plan".
 * @param extraPlans the tier's `family_profiles` quota (see
 *   formatPlansIncluded)
 */
export function plansPhrase(extraPlans: number): string {
  if (extraPlans < 0) return "Unlimited plans";
  if (extraPlans === 0) return "1 plan";
  return `Up to ${extraPlans + 1} plans`;
}

/**
 * Free vs Individual rows for the comparison table, from the API's limits.
 * - Rows where both plans match are dropped; they don't argue for upgrading.
 * - The plans row comes last and counts the account's first plan, which the
 *   quota leaves out.
 * @param overrides per-feature labels from the offering's metadata
 */
export function comparisonRows(
  limits: PlanLimits,
  overrides?: Partial<Record<QuotaFeature, FeatureCopy>>,
): ComparisonRow[] {
  const rows = COMPARED.filter(
    ({ feature }) => limits.free[feature] !== limits.individual[feature],
  ).map(({ feature, label }) => ({
    label: overrides?.[feature]?.label ?? label,
    free: formatLimit(feature, limits.free[feature]),
    individual: formatLimit(feature, limits.individual[feature]),
  }));

  if (limits.free.family_profiles !== limits.individual.family_profiles) {
    rows.push({
      label: overrides?.family_profiles?.label ?? PLANS_LABEL,
      free: formatPlansIncluded(limits.free.family_profiles),
      individual: formatPlansIncluded(limits.individual.family_profiles),
    });
  }
  return rows;
}

/**
 * "Unlimited legacy messages" / "Up to 3 trusted contacts" / "10 GB of …".
 * @param noun plural noun for counts
 */
export function limitPhrase(
  feature: QuotaFeature,
  limit: number,
  noun: string,
): string {
  if (feature === "storage_mb")
    return `${formatLimit(feature, limit)} of ${noun}`;
  if (limit < 0) return `Unlimited ${noun}`;
  return `Up to ${limit} ${noun}`;
}

/**
 * "Free includes 3." — the Free limit, said plainly, for feature notes.
 * @returns null when Free has no limit for this feature
 */
export function freeIncludes(
  feature: QuotaFeature,
  limits: PlanLimits,
): string | null {
  const limit = limits.free[feature];
  if (limit < 0) return null;
  return `Free includes ${formatLimit(feature, limit)}.`;
}
