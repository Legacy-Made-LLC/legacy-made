/**
 * usePlanLimit - Whether the account may add another plan, and what to show
 * when it can't
 *
 * Plans per subscription, counting the user's own: Free 1, Individual 3,
 * Family and Lifetime 5. The check always uses the account's OWN
 * subscription, never the one behind a shared plan that happens to be open.
 *
 * - Free at the limit: the paywall.
 * - Free, already owning as many plans as the subscription on sale includes
 *   (plans kept after a subscription ended): `limitNote` inline. Buying
 *   would make no room.
 * - A subscriber at the limit: there is nothing more to buy, so screens show
 *   `limitNote` inline too.
 * - Subscription not loaded yet: the form opens, and if the server refuses,
 *   a note without the paywall.
 *
 * Screens call `showLimit` and let it choose.
 */

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

import { useEntitlements } from "@/data/EntitlementsProvider";
import { usePlan } from "@/data/PlanProvider";
import { useUpgradePrompt } from "@/data/UpgradePromptContext";
import { useTierSummariesQuery } from "@/hooks/queries/useTierSummariesQuery";
import { parseEntitlementError } from "@/lib/entitlementHelpers";
import {
  planLimitNoteFor,
  planLimitRefusalFrom,
  planLimitResponse,
  type PlanLimitAccount,
} from "@/lib/paidLimit";
import { PLAN_LIMIT_PLACEMENT, planLimitsFrom } from "@/lib/paywall";
import { canAddPlan, plansIncluded } from "@/lib/quota";
import { queryKeys } from "@/lib/queryKeys";

/** What `showLimit` may be told about the refused action. */
interface ShowLimitOptions {
  /** Who the plan would be for ("Dad"), when known */
  subjectName?: string;
  /**
   * What the create request threw, when the server refused it. The note is
   * then built from the server's numbers, not the ones loaded before.
   */
  refusedWith?: unknown;
}

interface PlanLimit {
  /** Whether the account has room for one more plan */
  canAdd: boolean;
  /**
   * True when the account can't add a plan and the paywall has nothing to
   * offer it: a subscriber, or a Free account that already owns as many
   * plans as the subscription on sale includes. Show `limitNote` next to
   * the action; don't open the paywall.
   */
  isAtIncludedLimit: boolean;
  /** True when the user subscribes (any paid tier) */
  isSubscriber: boolean;
  /** Plain sentence saying the account's plans are all in use */
  limitNote: string;
  /**
   * Tell the user the account is at its plan limit: the paywall when
   * upgrading would make room, otherwise a note.
   * @param showNote shows the note next to the action that was refused
   * @param options who the plan is for, and the server's refusal if any
   */
  showLimit: (
    showNote: (note: string) => void,
    options?: ShowLimitOptions,
  ) => void;
  /**
   * Open the paywall for the plan limit. For a spot only reached while
   * `isAtIncludedLimit` is false; anywhere else use `showLimit`.
   * @param subjectName who the plan would be for ("Dad"), when known
   */
  openUpgrade: (subjectName?: string) => void;
}

export function usePlanLimit(): PlanLimit {
  const queryClient = useQueryClient();
  const { ownedPlans } = usePlan();
  const { getOwnQuotaInfo, isFree, isOwnTierKnown } = useEntitlements();
  const { showUpgradePrompt } = useUpgradePrompt();
  const tiersQuery = useTierSummariesQuery();

  const extraPlans = getOwnQuotaInfo("family_profiles");
  const ownedPlanCount = ownedPlans.length;
  // Until the account's own subscription is known, let the form open: the
  // server refuses the create at the limit, and screens handle that answer.
  // Only the account's own subscription counts here, not the open plan's.
  const canAdd = !isOwnTierKnown || canAddPlan(ownedPlanCount, extraPlans);
  const isSubscriber = isOwnTierKnown && !isFree;

  const accountPlansIncluded = plansIncluded(extraPlans);
  // Individual is the only subscription the paywall sells. Its quota counts
  // plans beyond the first; -1 means unlimited.
  const extraPlansOnSale = planLimitsFrom(tiersQuery.data).individual
    .family_profiles;
  const plansOnSale = extraPlansOnSale < 0 ? null : extraPlansOnSale + 1;

  const account = useMemo<PlanLimitAccount>(
    () => ({
      isKnown: isOwnTierKnown,
      isFree,
      ownedPlanCount,
      plansIncluded: accountPlansIncluded,
      plansOnSale,
    }),
    [isOwnTierKnown, isFree, ownedPlanCount, accountPlansIncluded, plansOnSale],
  );
  const limitNote = planLimitNoteFor(account);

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
    (showNote: (note: string) => void, options: ShowLimitOptions = {}) => {
      // A refusal carries the server's own numbers; use them over the ones
      // loaded before the request.
      const refusal =
        options.refusedWith === undefined
          ? null
          : planLimitRefusalFrom(
              parseEntitlementError(options.refusedWith)?.details,
            );
      if (planLimitResponse(account, refusal) === "paywall") {
        openUpgrade(options.subjectName);
        return;
      }
      refreshLimit();
      showNote(planLimitNoteFor(account, refusal));
    },
    [account, openUpgrade, refreshLimit],
  );

  return {
    canAdd,
    isAtIncludedLimit: !canAdd && planLimitResponse(account) === "note",
    isSubscriber,
    limitNote,
    showLimit,
    openUpgrade,
  };
}
