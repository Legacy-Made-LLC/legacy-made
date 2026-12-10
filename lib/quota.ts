/**
 * Quota helpers
 *
 * Pure functions behind EntitlementsProvider's quota and storage checks, kept
 * free of React so they can be unit tested.
 *
 * Conventions (from the API):
 * - `limit` of -1 means unlimited; `unlimited` mirrors it.
 * - Storage is in binary MB (bytes / 1024 / 1024).
 */

import type { EntitlementInfo, QuotaFeature, QuotaInfo } from "@/api/types";

/**
 * Free-tier entitlements, used before the API answers (signed out or loading).
 * Mirrors the API's Free tier so nothing looks locked while loading.
 */
export const DEFAULT_ENTITLEMENTS: EntitlementInfo = {
  tier: "free",
  tierName: "Free",
  tierDescription: "Get Oriented",
  pillars: ["important_info", "wishes", "messages", "family_access"],
  viewOnlyPillars: [],
  quotas: [
    quota("entries", "important information items", 5),
    quota("wishes", "wishes and guidance items", 3),
    quota("trusted_contacts", "trusted contacts", 1),
    quota("family_profiles", "additional plans", 0),
    quota("legacy_messages", "legacy messages", 2),
    quota("storage_mb", "storage (MB)", 500),
  ],
};

function quota(
  feature: QuotaFeature,
  displayName: string,
  limit: number,
): QuotaInfo {
  return { feature, displayName, limit, current: 0, unlimited: limit === -1 };
}

/**
 * Whether one more item fits within a quota.
 * @param info - the quota, or undefined when the API didn't return it
 * @returns false for an unknown quota, so a missing feature never unlocks
 */
export function hasQuotaRoom(info: QuotaInfo | undefined): boolean {
  if (!info) return false;
  if (info.unlimited) return true;
  return info.current < info.limit;
}

/**
 * Items left under a quota.
 * @returns Infinity when unlimited, 0 when unknown or used up
 */
export function remainingQuota(info: QuotaInfo | undefined): number {
  if (!info) return 0;
  if (info.unlimited) return Infinity;
  return Math.max(0, info.limit - info.current);
}

/**
 * How many plans a subscription includes, counting the account's first.
 * @param extraPlans - the account's own `family_profiles` quota, which counts
 *   plans beyond the first
 * @returns null when the quota is unknown or unlimited
 */
export function plansIncluded(
  extraPlans: QuotaInfo | undefined,
): number | null {
  if (!extraPlans || extraPlans.unlimited) return null;
  return extraPlans.limit + 1;
}

/**
 * Whether an account may add another plan. Mirrors the API's rule:
 * - The first plan is always allowed.
 * - Plans beyond the first need room in `family_profiles`.
 *
 * Usage is taken from the plans the app knows the account owns, which is
 * updated the moment a plan is created; the quota only supplies the limit.
 *
 * @param ownedPlanCount - plans the account owns now
 * @param extraPlans - the account's OWN `family_profiles` quota (never the
 *   quota of a shared plan that happens to be open)
 * @returns false when the quota is unknown, so a missing answer never unlocks
 */
export function canAddPlan(
  ownedPlanCount: number,
  extraPlans: QuotaInfo | undefined,
): boolean {
  if (ownedPlanCount <= 0) return true;
  if (!extraPlans) return false;
  if (extraPlans.unlimited) return true;
  return ownedPlanCount - 1 < extraPlans.limit;
}

/** Whether a quota is at 80% or more of its limit (a 0 limit counts as full). */
export function isNearQuota(info: QuotaInfo | undefined): boolean {
  if (!info || info.unlimited) return false;
  if (info.limit === 0) return true;
  return info.current / info.limit >= 0.8;
}

/**
 * Whether the plan can take another upload.
 * @param storage - the storage_mb quota
 */
export function hasStorageRoom(storage: QuotaInfo | undefined): boolean {
  if (!storage) return false;
  if (storage.unlimited) return true;
  if (storage.limit === 0) return false;
  return storage.current < storage.limit;
}

/**
 * Format a binary-MB amount for display.
 *
 * - Under 1 GB: whole MB, e.g. "450 MB".
 * - 1 GB and up: GB with at most one decimal, no trailing ".0",
 *   e.g. 10240 → "10 GB", 1536 → "1.5 GB".
 *
 * @param mb - megabytes as the API counts them (bytes / 1024 / 1024)
 */
export function formatStorageMB(mb: number): string {
  if (mb >= 1024) {
    const gb = Math.round((mb / 1024) * 10) / 10;
    return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
  }
  return `${Math.round(mb)} MB`;
}

/**
 * Storage usage line, e.g. "450 MB / 500 MB used".
 * @returns "" when the quota is unknown
 */
export function formatStorageUsage(storage: QuotaInfo | undefined): string {
  if (!storage) return "";
  if (storage.unlimited) return "Unlimited storage";
  if (storage.limit === 0) return "No storage included";
  return `${formatStorageMB(storage.current)} / ${formatStorageMB(storage.limit)} used`;
}
