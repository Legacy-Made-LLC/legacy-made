/**
 * usePlanList - Every plan the account can open, ready to show
 *
 * One list model for the Plans tab, the header and the quick switcher, so a
 * plan has the same name, chip color and "open" mark everywhere.
 *
 * Groups, in display order:
 * - the user's own plan
 * - plans the user manages for other people
 * - plans shared with the user (accepted ones; invitations are listed apart)
 */

import { useUser } from "@clerk/expo";
import { useMemo } from "react";

import type { Plan, SharedPlan } from "@/api/types";
import { usePlan } from "@/data/PlanProvider";
import { useSharedPlansQuery } from "@/hooks/queries/useSharedPlansQuery";
import {
  describeSharedPlanOwner,
  getInitial,
  getOwnedPlanAccent,
  getOwnedPlanName,
  getSharedPlanAccent,
  getSharedPlanName,
  getSharedPlanSubjectName,
  type PlanAccent,
} from "@/lib/planDisplay";
import { describePlanSubject } from "@/lib/planSubject";

/** What every row about a plan shows. */
interface PlanListItemBase {
  /** The plan's id */
  id: string;
  /** The plan's name: "My plan", "Linda's plan" or a nickname */
  name: string;
  /** A short second line, or null when there is nothing to add */
  detail: string | null;
  /** Letter for the chip; "" shows a person icon instead */
  initial: string;
  accent: PlanAccent;
  /** True for the plan that is open right now */
  isOpen: boolean;
}

/** A plan the user owns: their own, or one they manage for someone. */
export interface OwnedPlanListItem extends PlanListItemBase {
  kind: "own" | "managed";
  plan: Plan;
}

/** A plan someone shared with the user. */
export interface SharedPlanListItem extends PlanListItemBase {
  kind: "shared";
  sharedPlan: SharedPlan;
}

export type PlanListItem = OwnedPlanListItem | SharedPlanListItem;

export interface PlanList {
  /** The user's own plan, or null when they haven't started one */
  ownPlan: OwnedPlanListItem | null;
  managedPlans: OwnedPlanListItem[];
  /** Shared plans the user has accepted */
  sharedPlans: SharedPlanListItem[];
  /** Invitations the user hasn't answered yet */
  invitations: SharedPlan[];
  /** The plan that is open, or null when the account has none */
  openPlan: PlanListItem | null;
  /** How many plans the account can open: owned plus accepted shared ones */
  reachableCount: number;
  /** True while the shared plans are loading for the first time */
  isLoadingShared: boolean;
}

export function usePlanList(): PlanList {
  const { ownedPlans, selfPlan, planId, isViewingSharedPlan, sharedPlanInfo } =
    usePlan();
  const { data: allSharedPlans, isLoading: isLoadingShared } =
    useSharedPlansQuery();
  const { user } = useUser();
  const userInitial = getInitial(user?.firstName);

  return useMemo(() => {
    const openOwnedPlanId = isViewingSharedPlan ? null : planId;
    const openSharedPlanId = isViewingSharedPlan ? planId : null;

    const toOwnedItem = (plan: Plan): OwnedPlanListItem => {
      const isOwn = plan.id === selfPlan?.id;
      return {
        kind: isOwn ? "own" : "managed",
        plan,
        id: plan.id,
        name: getOwnedPlanName(plan),
        // A nickname hides whose plan it is, so say so underneath.
        detail: isOwn
          ? plan.nickname?.trim()
            ? "Your own plan"
            : null
          : describePlanSubject(plan),
        initial: isOwn ? userInitial : getInitial(plan.forName),
        accent: getOwnedPlanAccent(plan),
        isOpen: plan.id === openOwnedPlanId,
      };
    };

    const toSharedItem = (sharedPlan: SharedPlan): SharedPlanListItem => ({
      kind: "shared",
      sharedPlan,
      id: sharedPlan.planId,
      name: getSharedPlanName(sharedPlan),
      detail: describeSharedPlanOwner(sharedPlan),
      initial: getInitial(getSharedPlanSubjectName(sharedPlan)),
      accent: getSharedPlanAccent(sharedPlan),
      isOpen: sharedPlan.planId === openSharedPlanId,
    });

    const ownPlan = selfPlan ? toOwnedItem(selfPlan) : null;
    const managedPlans = ownedPlans
      .filter((plan) => plan.id !== selfPlan?.id)
      .map(toOwnedItem);
    const sharedPlans = (allSharedPlans ?? [])
      .filter((sharedPlan) => sharedPlan.accessStatus === "accepted")
      .map(toSharedItem);
    const invitations = (allSharedPlans ?? []).filter(
      (sharedPlan) => sharedPlan.accessStatus === "pending",
    );

    const everyPlan: PlanListItem[] = [
      ...(ownPlan ? [ownPlan] : []),
      ...managedPlans,
      ...sharedPlans,
    ];

    // A shared plan can be open before (or without) being in the fetched
    // list, e.g. right after accepting an invitation. Show it from what the
    // plan provider knows.
    const openPlan =
      everyPlan.find((item) => item.isOpen) ??
      (isViewingSharedPlan && sharedPlanInfo
        ? { ...toSharedItem(sharedPlanInfo), isOpen: true }
        : null);

    return {
      ownPlan,
      managedPlans,
      sharedPlans,
      invitations,
      openPlan,
      reachableCount: everyPlan.length,
      isLoadingShared,
    };
  }, [
    ownedPlans,
    selfPlan,
    planId,
    isViewingSharedPlan,
    sharedPlanInfo,
    allSharedPlans,
    isLoadingShared,
    userInitial,
  ]);
}
