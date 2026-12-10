/**
 * Shared Plans Mutation Hooks
 *
 * TanStack Query hooks for accepting and declining shared plan invitations.
 * Uses the planId-based endpoints: POST /shared-plans/:planId/accept|decline
 *
 * Both write the signed-in user's own shared-plans list
 * (queryKeys.sharedPlans.forUser). The key is taken when the request starts
 * and reused for the rollback, so a request that fails after the user has
 * signed out can't put their list where the next account would read it.
 */

import { useAuth } from "@clerk/expo";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useApi } from "@/api";
import type { SharedPlan } from "@/api/types";
import { queryKeys } from "@/lib/queryKeys";

/**
 * Hook for accepting a shared plan invitation
 *
 * Optimistically updates the shared plan's status to "accepted"
 * and invalidates related queries on completion.
 */
export function useAcceptSharedPlan() {
  const queryClient = useQueryClient();
  const { sharedPlans } = useApi();
  const { userId } = useAuth();

  return useMutation({
    mutationFn: (planId: string) => {
      return sharedPlans.accept(planId);
    },
    onMutate: async (planId) => {
      // The list of the user who is answering, for every step of this request
      const sharedPlansKey = queryKeys.sharedPlans.forUser(userId);
      await queryClient.cancelQueries({ queryKey: sharedPlansKey });

      const previousSharedPlans =
        queryClient.getQueryData<SharedPlan[]>(sharedPlansKey);

      // Optimistically update status to accepted
      if (previousSharedPlans) {
        queryClient.setQueryData<SharedPlan[]>(
          sharedPlansKey,
          previousSharedPlans.map((sp) =>
            sp.planId === planId
              ? { ...sp, accessStatus: "accepted" as const }
              : sp,
          ),
        );
      }

      return { previousSharedPlans, sharedPlansKey };
    },
    onError: (_err, _planId, context) => {
      if (context?.previousSharedPlans) {
        queryClient.setQueryData(
          context.sharedPlansKey,
          context.previousSharedPlans,
        );
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.sharedPlans.all(),
      });
    },
  });
}

/**
 * Hook for declining a shared plan invitation
 *
 * Optimistically removes the shared plan from the list.
 */
export function useDeclineSharedPlan() {
  const queryClient = useQueryClient();
  const { sharedPlans } = useApi();
  const { userId } = useAuth();

  return useMutation({
    mutationFn: (planId: string) => {
      return sharedPlans.decline(planId);
    },
    onMutate: async (planId) => {
      // The list of the user who is answering, for every step of this request
      const sharedPlansKey = queryKeys.sharedPlans.forUser(userId);
      await queryClient.cancelQueries({ queryKey: sharedPlansKey });

      const previousSharedPlans =
        queryClient.getQueryData<SharedPlan[]>(sharedPlansKey);

      // Optimistically remove declined plan from list
      if (previousSharedPlans) {
        queryClient.setQueryData<SharedPlan[]>(
          sharedPlansKey,
          previousSharedPlans.filter((sp) => sp.planId !== planId),
        );
      }

      return { previousSharedPlans, sharedPlansKey };
    },
    onError: (_err, _planId, context) => {
      if (context?.previousSharedPlans) {
        queryClient.setQueryData(
          context.sharedPlansKey,
          context.previousSharedPlans,
        );
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.sharedPlans.all(),
      });
    },
  });
}
