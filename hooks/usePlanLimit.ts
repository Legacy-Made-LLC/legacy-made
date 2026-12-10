/**
 * usePlanLimit - Whether the account may add another plan, and what to show
 * when it can't
 *
 * Plans per subscription, counting the user's own: Free 1, Individual 3,
 * Family and Lifetime 5. The check always uses the account's OWN
 * subscription, never the one behind a shared plan that happens to be open.
 *
 * - Free at the limit: the paywall.
 * - A subscriber at the limit: there is nothing more to buy, so screens show
 *   `limitNote` inline instead.
 * - Subscription not loaded yet: the form opens, and if the server refuses,
 *   a note without the paywall.
 *
 * Screens call `showLimit` and let it choose.
 */

import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { useEntitlements } from "@/data/EntitlementsProvider";
import { usePlan } from "@/data/PlanProvider";
import { useUpgradePrompt } from "@/data/UpgradePromptContext";
import {
  PLAN_LIMIT_NOTE_TIER_UNKNOWN,
  planLimitNote,
  planLimitResponse,
} from "@/lib/paidLimit";
import { PLAN_LIMIT_PLACEMENT } from "@/lib/paywall";
import { canAddPlan, plansIncluded } from "@/lib/quota";
import { queryKeys } from "@/lib/queryKeys";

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
  /** Plain sentence saying the account's plans are all in use */
  limitNote: string;
  /**
   * Tell the user the account is at its plan limit: the paywall for a Free
   * account, otherwise the note.
   * @param showNote shows the note next to the action that was refused
   * @param subjectName who the plan would be for ("Dad"), when known
   */
  showLimit: (showNote: (note: string) => void, subjectName?: string) => void;
  /**
   * Open the paywall for the plan limit. For a spot only a Free account
   * reaches; anywhere else use `showLimit`.
   * @param subjectName who the plan would be for ("Dad"), when known
   */
  openUpgrade: (subjectName?: string) => void;
}

export function usePlanLimit(): PlanLimit {
  const queryClient = useQueryClient();
  const { ownedPlans } = usePlan();
  const { getOwnQuotaInfo, isFree, isOwnTierKnown } = useEntitlements();
  const { showUpgradePrompt } = useUpgradePrompt();

  const extraPlans = getOwnQuotaInfo("family_profiles");
  // Until the account's own subscription is known, let the form open: the
  // server refuses the create at the limit, and screens handle that answer.
  // Only the account's own subscription counts here, not the open plan's.
  const canAdd = !isOwnTierKnown || canAddPlan(ownedPlans.length, extraPlans);
  const isSubscriber = isOwnTierKnown && !isFree;
  const limitNote = isOwnTierKnown
    ? planLimitNote(plansIncluded(extraPlans))
    : PLAN_LIMIT_NOTE_TIER_UNKNOWN;

  // The numbers behind a refusal may be out of date (a subscription changed
  // or a plan removed on another device). Refresh them, so the next try is
  // judged on current ones.
  const refreshLimit = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: queryKeys.entitlements.all() });
    queryClient.invalidateQueries({ queryKey: queryKeys.plan.owned() });
  }, [queryClient]);

  const openUpgrade = useCallback(
    (subjectName?: string) => {
      refreshLimit();
      showUpgradePrompt({ placement: PLAN_LIMIT_PLACEMENT, subjectName });
    },
    [refreshLimit, showUpgradePrompt],
  );

  const showLimit = useCallback(
    (showNote: (note: string) => void, subjectName?: string) => {
      const response = planLimitResponse({ isKnown: isOwnTierKnown, isFree });
      if (response === "paywall") {
        openUpgrade(subjectName);
        return;
      }
      refreshLimit();
      showNote(limitNote);
    },
    [isOwnTierKnown, isFree, limitNote, openUpgrade, refreshLimit],
  );

  return {
    canAdd,
    isAtIncludedLimit: !canAdd && isSubscriber,
    isSubscriber,
    limitNote,
    showLimit,
    openUpgrade,
  };
}
