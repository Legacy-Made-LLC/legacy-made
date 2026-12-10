/**
 * usePlanLimit - Whether the account may add another plan, and what to show
 * when it can't
 *
 * Plans per subscription, counting the user's own: Free 1, Individual 3,
 * Family and Lifetime 5. The check always uses the account's OWN
 * subscription, never the one behind a shared plan that happens to be open.
 *
 * - Free at the limit: `openUpgrade` shows the paywall.
 * - A subscriber at the limit: there is nothing more to buy, so screens show
 *   `limitNote` inline instead.
 */

import { useCallback } from "react";

import { useEntitlements } from "@/data/EntitlementsProvider";
import { usePlan } from "@/data/PlanProvider";
import { useUpgradePrompt } from "@/data/UpgradePromptContext";
import { planLimitNote } from "@/lib/paidLimit";
import { PLAN_LIMIT_PLACEMENT } from "@/lib/paywall";
import { canAddPlan, plansIncluded } from "@/lib/quota";

interface PlanLimit {
  /** Whether the account has room for one more plan */
  canAdd: boolean;
  /**
   * True when the account can't add a plan and already subscribes. Show
   * `limitNote` next to the action; don't open the paywall.
   */
  isAtIncludedLimit: boolean;
  /** True when the user subscribes (any paid tier) */
  isSubscriber: boolean;
  /** Plain sentence saying the subscription's plans are all in use */
  limitNote: string;
  /**
   * Open the paywall for the plan limit.
   * @param subjectName who the plan would be for ("Dad"), when known
   */
  openUpgrade: (subjectName?: string) => void;
}

export function usePlanLimit(): PlanLimit {
  const { ownedPlans } = usePlan();
  const { getOwnQuotaInfo, isFree, isLoading, error } = useEntitlements();
  const { showUpgradePrompt } = useUpgradePrompt();

  const extraPlans = getOwnQuotaInfo("family_profiles");
  // Until the account's entitlements are known, let the form open: the
  // server refuses the create at the limit, and screens handle that answer.
  const limitKnown = !isLoading && !error;
  const canAdd = !limitKnown || canAddPlan(ownedPlans.length, extraPlans);
  const isSubscriber = limitKnown && !isFree;

  const openUpgrade = useCallback(
    (subjectName?: string) => {
      showUpgradePrompt({ placement: PLAN_LIMIT_PLACEMENT, subjectName });
    },
    [showUpgradePrompt],
  );

  return {
    canAdd,
    isAtIncludedLimit: !canAdd && isSubscriber,
    isSubscriber,
    limitNote: planLimitNote(plansIncluded(extraPlans)),
    openUpgrade,
  };
}
