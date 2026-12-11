/**
 * useJustDeletedPlan - The plan the person deleted a moment ago
 *
 * A plan is deleted on its own page, and the person lands on the Plans
 * list, where the plan now sits at the very end under "Recently deleted".
 * The list reads this to say what happened and where the way back is.
 *
 * - Set when a delete succeeds (useDeletePlanMutation).
 * - Cleared when the person leaves the Plans list, restores or adds a
 *   plan, or opens a plan shared with them.
 * - Kept per account, so it can't be shown to the next person to sign in
 *   on this device.
 */

import { useAuth } from "@clerk/expo";
import { useSyncExternalStore } from "react";

import type { DeletedPlan } from "@/api/types";

interface JustDeletedPlan {
  /** The account that deleted it */
  userId: string;
  plan: DeletedPlan;
}

let justDeleted: JustDeletedPlan | null = null;
const listeners = new Set<() => void>();

function setJustDeleted(next: JustDeletedPlan | null) {
  if (justDeleted === next) return;
  justDeleted = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return justDeleted;
}

/**
 * Remember a plan as the one just deleted.
 * @param userId the account that deleted it
 * @param plan the plan, as the API answered the delete
 */
export function noteJustDeletedPlan(userId: string, plan: DeletedPlan) {
  setJustDeleted({ userId, plan });
}

/**
 * Stop saying a plan was just deleted.
 * @param planId only when this is the plan remembered; any plan when omitted
 */
export function clearJustDeletedPlan(planId?: string) {
  if (planId !== undefined && justDeleted?.plan.id !== planId) return;
  setJustDeleted(null);
}

/**
 * @returns the plan the signed-in account deleted a moment ago, or null
 */
export function useJustDeletedPlan(): DeletedPlan | null {
  const { userId } = useAuth();
  const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return current && current.userId === userId ? current.plan : null;
}
