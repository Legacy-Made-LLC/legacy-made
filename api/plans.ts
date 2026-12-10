/**
 * Plans API Service - the plans the current user owns
 */

import type { ApiClient } from "./client";
import type { CreatePlanRequest, Plan, UpdatePlanRequest } from "./types";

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
  };
}

/**
 * Type for the plans service
 */
export type PlansService = ReturnType<typeof createPlansService>;
