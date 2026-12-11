/**
 * Plans API Service - the plans the current user owns
 */

import type { ApiClient } from "./client";
import type {
  CreatePlanRequest,
  DeletedPlan,
  Plan,
  UpdatePlanRequest,
} from "./types";

const PLANS_PATH = "/plans";

/**
 * Create plans service bound to an API client
 */
export function createPlansService(client: ApiClient) {
  return {
    /**
     * List the plans the current user owns.
     * @returns their own plan first, then the rest oldest first; empty when
     *   they own none
     */
    list: async (): Promise<Plan[]> => {
      return client.get<Plan[]>(PLANS_PATH);
    },

    /**
     * Create a plan for the current user or for someone they help.
     * Fails with a QUOTA_EXCEEDED entitlement error at the plan limit.
     */
    create: async (data: CreatePlanRequest): Promise<Plan> => {
      return client.post<Plan>(PLANS_PATH, data);
    },

    /** Change a plan's nickname or the details of who it is for. */
    update: async (planId: string, data: UpdatePlanRequest): Promise<Plan> => {
      return client.patch<Plan>(`${PLANS_PATH}/${planId}`, data);
    },

    /**
     * Delete a plan the current user owns. Nothing is removed yet: the plan
     * can be restored until `purgeAt`.
     * - Repeating the call answers the same plan and changes nothing.
     * - 404 when the user doesn't own the plan or it is past its window.
     * - 409 with code `deleted_plans_limit_reached` when the account already
     *   has as many deleted plans waiting as it may.
     * @returns the plan with `deletedAt` and `purgeAt`
     */
    remove: async (planId: string): Promise<DeletedPlan> => {
      return client.delete<DeletedPlan>(`${PLANS_PATH}/${planId}`);
    },

    /**
     * Bring back a deleted plan as it was.
     * - Needs a free plan slot: fails with a QUOTA_EXCEEDED entitlement
     *   error at the plan limit.
     * - 409 for the user's own plan when they have started another since.
     * - 404 when the plan is past its window or already removed.
     * @returns the live plan
     */
    restore: async (planId: string): Promise<Plan> => {
      return client.post<Plan>(`${PLANS_PATH}/${planId}/restore`, {});
    },

    /**
     * List the plans the current user deleted that can still be restored.
     * @returns most recently deleted first; empty when there are none
     */
    listDeleted: async (): Promise<DeletedPlan[]> => {
      return client.get<DeletedPlan[]>(`${PLANS_PATH}/deleted`);
    },
  };
}

/**
 * Type for the plans service
 */
export type PlansService = ReturnType<typeof createPlansService>;
