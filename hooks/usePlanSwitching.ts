/**
 * usePlanSwitching - Switch between plans with a cross-fade
 *
 * Covers the plans the user owns (their own and the ones they manage for
 * other people) and the plans shared with them. The wording follows the open
 * plan by itself (see PlanLocaleProvider), so switching only changes the plan.
 *
 * Uses PlanTransitionContext for a smooth cross-fade overlay during the switch.
 * Every switch ends on the Home tab with nothing stacked over the tabs, so a
 * screen about the plan that was open before can't be reached with Back.
 */

import { useCallback } from "react";

import type { Plan, SharedPlan } from "@/api/types";
import { usePlanTransition } from "@/contexts/PlanTransitionContext";
import { usePlan } from "@/data/PlanProvider";
import { isShowingTabs } from "@/lib/navigationState";
import { getOwnedPlanName, getSharedPlanName } from "@/lib/planDisplay";
import { router, useNavigationContainerRef, type Href } from "expo-router";

import { toast } from "./useToast";

const HOME_TAB: Href = "/(app)/(tabs)/home";

/**
 * Returns a function that shows one of the tabs, closing anything open over
 * the tabs first.
 *
 * It reads the navigation state when called, because it can be asked for
 * from a tab, from a screen over the tabs (plan detail, the header's plan
 * list), from a screen that has already closed, or while the tabs aren't
 * mounted (behind a loader, or with the welcome list in their place).
 *
 * - On the tabs: push, which the tab navigator turns into a tab switch.
 * - Anywhere else: pop to the tabs. A push there would stop at a navigator
 *   higher up and add a second copy of the tabs, or of the whole signed-in
 *   app, that Back would then reveal.
 */
export function useShowTab() {
  const navigationRef = useNavigationContainerRef();

  return useCallback(
    (tabHref: Href) => {
      const rootState = navigationRef.isReady()
        ? navigationRef.getRootState()
        : undefined;
      if (isShowingTabs(rootState)) {
        router.push(tabHref);
      } else {
        router.dismissTo(tabHref);
      }
    },
    [navigationRef],
  );
}

export function usePlanSwitching() {
  const {
    viewSharedPlan,
    returnToOwnedPlan,
    switchToOwnedPlan: selectOwnedPlan,
    isViewingSharedPlan,
    sharedPlanInfo,
    activeOwnedPlan,
  } = usePlan();
  const { transition } = usePlanTransition();
  const showTab = useShowTab();
  const showHomeTab = useCallback(() => showTab(HOME_TAB), [showTab]);

  const switchToSharedPlan = useCallback(
    (sharedPlan: SharedPlan) => {
      // Prevent navigating to an already-revoked plan
      if (
        sharedPlan.accessStatus === "revoked_by_owner" ||
        sharedPlan.accessStatus === "revoked_by_contact"
      ) {
        toast.info({
          title: "Access no longer available",
          message: `${sharedPlan.ownerFirstName} has updated your access to this plan.`,
        });
        return;
      }

      transition(`Opening ${getSharedPlanName(sharedPlan)}`, () => {
        viewSharedPlan(sharedPlan);
        showHomeTab();
      });
    },
    [viewSharedPlan, transition, showHomeTab],
  );

  /** Open one of the plans the user owns. */
  const switchToOwnedPlan = useCallback(
    (plan: Plan) => {
      transition(`Opening ${getOwnedPlanName(plan)}`, () => {
        selectOwnedPlan(plan.id);
        showHomeTab();
      });
    },
    [selectOwnedPlan, transition, showHomeTab],
  );

  /** Leave a shared plan for the owned plan that was open before it. */
  const switchBackToOwnedPlan = useCallback(() => {
    const label = activeOwnedPlan
      ? `Opening ${getOwnedPlanName(activeOwnedPlan)}`
      : "Returning";
    transition(label, () => {
      returnToOwnedPlan();
      showHomeTab();
    });
  }, [activeOwnedPlan, returnToOwnedPlan, transition, showHomeTab]);

  return {
    switchToSharedPlan,
    switchToOwnedPlan,
    switchBackToOwnedPlan,
    isViewingSharedPlan,
    sharedPlanInfo,
    /** The owned plan that is open, or that a shared plan was opened from */
    activeOwnedPlan,
  };
}
