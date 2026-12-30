/**
 * EntitlementsProvider - Manages user entitlements and provides access checks
 *
 * Two entitlement sources:
 * - Plan entitlements (GET /plans/:planId/entitlements): used for all access
 *   checks — pillar locks, quotas, storage. The backend resolves the correct
 *   entitlements for the plan regardless of whether it's the user's own plan
 *   or a shared plan.
 * - User entitlements (GET /entitlements): used only for account menu display
 *   values (tier badge, upgrade prompts).
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from "react";

import type {
  EntitlementInfo,
  Pillar,
  QuotaFeature,
  QuotaInfo,
  SubscriptionTier,
} from "@/api/types";
import { usePlan } from "@/data/PlanProvider";
import {
  useEntitlementsQuery,
  usePlanEntitlementsQuery,
} from "@/hooks/queries/useEntitlementsQuery";
import {
  DEFAULT_ENTITLEMENTS,
  formatStorageUsage,
  hasQuotaRoom,
  hasStorageRoom,
  isNearQuota,
  remainingQuota,
} from "@/lib/quota";

export interface EntitlementsContextType {
  /** Plan entitlements — used for all access checks (pillar locks, quotas) */
  entitlements: EntitlementInfo;
  /** Whether entitlements are currently loading */
  isLoading: boolean;
  /** Error if entitlements failed to load */
  error: Error | null;
  /** Refetch entitlements */
  refetch: () => void;

  // Computed values (always reflect the viewer's own subscription)
  /** Viewer's current subscription tier */
  tier: SubscriptionTier;
  /** Viewer's human-readable tier name */
  tierName: string;
  /** Marketing tagline for the viewer's tier */
  tierDescription: string;
  /** Whether the viewer is on free tier */
  isFree: boolean;
  /**
   * Whether the viewer's own subscription has loaded at least once. Until
   * then `tier` and `isFree` hold the Free defaults, which say nothing about
   * the viewer: don't sell an upgrade on them.
   */
  isOwnTierKnown: boolean;
  /** Whether the viewer has cancelled but retains access until currentPeriodEnd */
  cancellationPending: boolean;
  /** ISO date when the current paid period ends (null for free/lifetime/never-paid) */
  currentPeriodEnd: string | null;
  /** Set while a senior living community pays for the viewer's access */
  providedBy: EntitlementInfo["providedBy"];
  /**
   * Quota info from the viewer's OWN subscription, for account displays.
   * Unlike getQuotaInfo, it ignores the shared plan being viewed.
   */
  getOwnQuotaInfo: (feature: QuotaFeature) => QuotaInfo | undefined;

  // Access check methods (use plan entitlements)
  /** Check if a pillar can be edited (full access) */
  canEditPillar: (pillar: Pillar) => boolean;
  /** Check if a pillar can be viewed (either editable or view-only) */
  canViewPillar: (pillar: Pillar) => boolean;
  /** Check if a pillar is view-only */
  isViewOnlyPillar: (pillar: Pillar) => boolean;
  /** Check if a pillar is locked (not in pillars or viewOnlyPillars) */
  isLockedPillar: (pillar: Pillar) => boolean;

  // Quota check methods (use plan entitlements)
  /** Check if user can create a new item (within quota) */
  canCreate: (feature: QuotaFeature) => boolean;
  /** Get remaining quota for a feature */
  getRemainingQuota: (feature: QuotaFeature) => number;
  /** Get quota info for a feature */
  getQuotaInfo: (feature: QuotaFeature) => QuotaInfo | undefined;
  /** Get display string for quota usage */
  getQuotaDisplay: (feature: QuotaFeature) => string;
  /** Check if approaching limit (80%+ used) */
  isApproachingLimit: (feature: QuotaFeature) => boolean;

  // Storage-specific methods (use plan entitlements)
  /** Check if the plan can take another upload (storage quota > 0 and not full) */
  canUpload: () => boolean;
  /** Get storage used in MB */
  getStorageUsedMB: () => number;
  /** Get storage limit in MB */
  getStorageLimitMB: () => number;
  /** Get remaining storage in MB */
  getStorageRemainingMB: () => number;
  /** Get formatted storage display string (e.g., "450 MB / 500 MB used") */
  getStorageDisplay: () => string;
  /** Check if storage is full */
  isStorageFull: () => boolean;
  /** Check if storage is unlimited */
  isStorageUnlimited: () => boolean;
}

const EntitlementsContext = createContext<EntitlementsContextType | undefined>(
  undefined,
);

interface EntitlementsProviderProps {
  children: ReactNode;
}

export function EntitlementsProvider({ children }: EntitlementsProviderProps) {
  const { planId } = usePlan();

  // User's own entitlements — only for account menu display (tier, tierName)
  const ownQuery = useEntitlementsQuery();

  // Plan entitlements — used for all access checks (pillar locks, quotas, storage).
  // The backend resolves the correct entitlements for any plan, whether it's
  // the user's own or a shared plan they're viewing.
  const planQuery = usePlanEntitlementsQuery(planId);

  const ownEntitlements = ownQuery.data ?? DEFAULT_ENTITLEMENTS;
  const planEntitlements = planQuery.data ?? DEFAULT_ENTITLEMENTS;

  const isLoading = ownQuery.isLoading || planQuery.isLoading;
  const isOwnTierKnown = ownQuery.data !== undefined;
  const error = ownQuery.error ?? planQuery.error ?? null;

  const refetch = useCallback(() => {
    ownQuery.refetch();
    planQuery.refetch();
  }, [ownQuery, planQuery]);

  const value = useMemo<EntitlementsContextType>(() => {
    // Plan entitlements drive all access checks
    const entitlements = planEntitlements;

    // Display values reflect the viewer's own subscription
    // (for account menu, upgrade prompts, tier badges)
    const tier = ownEntitlements.tier;
    const tierName = ownEntitlements.tierName;
    const tierDescription = ownEntitlements.tierDescription;
    const isFree = tier === "free";
    const cancellationPending =
      ownEntitlements.subscription?.cancellationPending ?? false;
    const currentPeriodEnd =
      ownEntitlements.subscription?.currentPeriodEnd ?? null;
    const providedBy = ownEntitlements.providedBy;

    // Access check methods — operate on the plan's entitlements
    const canEditPillar = (pillar: Pillar): boolean => {
      return entitlements.pillars.includes(pillar);
    };

    const isViewOnlyPillar = (pillar: Pillar): boolean => {
      return entitlements.viewOnlyPillars.includes(pillar);
    };

    const canViewPillar = (pillar: Pillar): boolean => {
      return canEditPillar(pillar) || isViewOnlyPillar(pillar);
    };

    const isLockedPillar = (pillar: Pillar): boolean => {
      return !canViewPillar(pillar);
    };

    // Quota check methods
    const getQuotaInfo = (feature: QuotaFeature): QuotaInfo | undefined => {
      return entitlements.quotas.find((q) => q.feature === feature);
    };

    const getOwnQuotaInfo = (feature: QuotaFeature): QuotaInfo | undefined =>
      ownEntitlements.quotas.find((q) => q.feature === feature);

    const canCreate = (feature: QuotaFeature): boolean =>
      hasQuotaRoom(getQuotaInfo(feature));

    const getRemainingQuota = (feature: QuotaFeature): number =>
      remainingQuota(getQuotaInfo(feature));

    const getQuotaDisplay = (feature: QuotaFeature): string => {
      const quota = getQuotaInfo(feature);
      if (!quota) return "";
      if (quota.unlimited) return "Unlimited";
      return `${quota.current} of ${quota.limit} ${quota.displayName}`;
    };

    const isApproachingLimit = (feature: QuotaFeature): boolean =>
      isNearQuota(getQuotaInfo(feature));

    // Storage-specific methods
    const getStorageQuota = (): QuotaInfo | undefined => {
      return getQuotaInfo("storage_mb");
    };

    const canUpload = (): boolean => hasStorageRoom(getStorageQuota());

    const getStorageUsedMB = (): number => {
      const quota = getStorageQuota();
      return quota?.current ?? 0;
    };

    const getStorageLimitMB = (): number => {
      const quota = getStorageQuota();
      if (!quota) return 0;
      if (quota.unlimited) return Infinity;
      return quota.limit;
    };

    const getStorageRemainingMB = (): number => {
      const quota = getStorageQuota();
      if (!quota) return 0;
      if (quota.unlimited) return Infinity;
      return Math.max(0, quota.limit - quota.current);
    };

    const getStorageDisplay = (): string =>
      formatStorageUsage(getStorageQuota());

    const isStorageFull = (): boolean => {
      const quota = getStorageQuota();
      if (!quota) return true;
      if (quota.unlimited) return false;
      return quota.current >= quota.limit;
    };

    const isStorageUnlimited = (): boolean => {
      const quota = getStorageQuota();
      return quota?.unlimited ?? false;
    };

    return {
      entitlements,
      isLoading,
      error: error ?? null,
      refetch,
      tier,
      tierName,
      tierDescription,
      isFree,
      isOwnTierKnown,
      cancellationPending,
      currentPeriodEnd,
      providedBy,
      getOwnQuotaInfo,
      canEditPillar,
      canViewPillar,
      isViewOnlyPillar,
      isLockedPillar,
      canCreate,
      getRemainingQuota,
      getQuotaInfo,
      getQuotaDisplay,
      isApproachingLimit,
      canUpload,
      getStorageUsedMB,
      getStorageLimitMB,
      getStorageRemainingMB,
      getStorageDisplay,
      isStorageFull,
      isStorageUnlimited,
    };
  }, [
    planEntitlements,
    ownEntitlements,
    isLoading,
    isOwnTierKnown,
    error,
    refetch,
  ]);

  return (
    <EntitlementsContext.Provider value={value}>
      {children}
    </EntitlementsContext.Provider>
  );
}

/**
 * Hook to access entitlements context
 *
 * - `tier`, `tierName`, `isFree` — viewer's own subscription (account menu, tier badges)
 * - `canEditPillar`, `canCreate`, quota/storage methods — plan entitlements
 *   (resolved by the backend for the active plan, own or shared)
 *
 * @example
 * ```tsx
 * function MyComponent() {
 *   const { canEditPillar, isApproachingLimit, tier } = useEntitlements();
 *
 *   if (!canEditPillar('wishes')) {
 *     return <LockedFeatureOverlay />;
 *   }
 *
 *   return <WishesForm showQuotaWarning={isApproachingLimit('entries')} />;
 * }
 * ```
 */
/**
 * Entitlements when rendered inside EntitlementsProvider, otherwise undefined.
 * For shared UI (like the upgrade prompt) that can render either side of it.
 */
export function useOptionalEntitlements(): EntitlementsContextType | undefined {
  return useContext(EntitlementsContext);
}

export function useEntitlements() {
  const context = useContext(EntitlementsContext);
  if (context === undefined) {
    throw new Error(
      "useEntitlements must be used within an EntitlementsProvider",
    );
  }
  return context;
}
