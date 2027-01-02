/**
 * Wishes Mutation Hooks
 *
 * TanStack Query hooks for creating, updating, and deleting wishes.
 * Includes optimistic updates for a responsive UI.
 *
 * Follows same pattern as useEntriesMutations.ts for consistency.
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import { useApi } from "@/api";
import type {
  CreateWishRequest,
  EntitlementInfo,
  MetadataSchema,
  UpdateWishRequest,
  Wish,
} from "@/api/types";
import { useOptionalCrypto } from "@/lib/crypto/CryptoProvider";
import { dekForSave } from "@/lib/crypto/saveKey";
import { keepSaveInItsPlan, PlanChangedError } from "@/lib/savePlan";
import {
  decryptIfEncrypted,
  encryptForCreate,
  encryptForUpdate,
} from "@/lib/crypto/entryEncryption";
import { useEntitlements } from "@/data/EntitlementsProvider";
import { usePlan } from "@/data/PlanProvider";
import { useSetProgressIfNew } from "@/hooks/queries/useProgressMutations";
import {
  isQuotaExceededFor,
  parseEntitlementError,
} from "@/lib/entitlementHelpers";
import { logger } from "@/lib/logger";
import { mutationKeys, queryKeys } from "@/lib/queryKeys";
import { toUpdateRequest, UnansweredCreates } from "@/lib/unansweredCreates";

/**
 * Custom error for quota exceeded (client-side check)
 */
export class WishQuotaExceededError extends Error {
  code = "QUOTA_EXCEEDED" as const;
  limit: number;
  current: number;

  constructor(limit: number, current: number) {
    super(
      `You've reached your limit of ${limit} wishes. Upgrade your plan to add more.`,
    );
    this.name = "WishQuotaExceededError";
    this.limit = limit;
    this.current = current;
  }
}

/**
 * Turn the API's quota refusal (403 QUOTA_EXCEEDED for wishes) into the
 * same error the client-side check throws, so screens handle both alike.
 * Other errors pass through unchanged.
 */
export function toWishQuotaExceededError(error: unknown): unknown {
  if (!isQuotaExceededFor(error, "wishes")) return error;
  const details = parseEntitlementError(error)?.details;
  return new WishQuotaExceededError(details?.limit ?? 0, details?.current ?? 0);
}

const rethrowWishQuota = (error: unknown): never => {
  throw toWishQuotaExceededError(error);
};

interface CreateWishData<T = Record<string, unknown>> {
  title?: string;
  notes?: string | null;
  metadata: T;
  /** Display schema for rendering metadata */
  metadataSchema: MetadataSchema;
}

interface UpdateWishData<T = Record<string, unknown>> {
  title?: string;
  notes?: string | null;
  metadata?: Partial<T>;
  /** Full replacement of display schema (if provided) */
  metadataSchema?: MetadataSchema;
}

/**
 * Optimistically adjust the wishes quota count.
 */
function updateWishesQuota(
  entitlements: EntitlementInfo | undefined,
  delta: number,
): EntitlementInfo | undefined {
  if (!entitlements) return undefined;

  return {
    ...entitlements,
    quotas: entitlements.quotas.map((quota) =>
      quota.feature === "wishes"
        ? { ...quota, current: Math.max(0, quota.current + delta) }
        : quota,
    ),
  };
}

/**
 * Hook for creating a new wish with optimistic updates
 *
 * @param taskKey - The task key for the wish (e.g., "wishes.carePrefs.whatMatters")
 * @returns Mutation object with mutate/mutateAsync functions
 *
 * @example
 * ```tsx
 * const createWish = useCreateWish('wishes.carePrefs.whatMatters');
 *
 * await createWish.mutateAsync({
 *   title: 'My Values',
 *   metadata: { values: ['comfort', 'connected'] }
 * });
 * ```
 */
export function useCreateWish<T = Record<string, unknown>>(
  taskKey: string | undefined,
) {
  const queryClient = useQueryClient();
  const { planId, isReadOnly } = usePlan();
  const { wishes } = useApi();
  const { canCreate, getQuotaInfo } = useEntitlements();
  const { setIfNew } = useSetProgressIfNew();
  const crypto = useOptionalCrypto();

  const [unansweredCreates] = useState(() => new UnansweredCreates());

  const mutation = useMutation({
    mutationKey: mutationKeys.planContent(planId, "wishes.create"),
    mutationFn: async (data: CreateWishData<T>) => {
      if (isReadOnly) {
        throw new Error("This plan is read-only");
      }
      if (!planId || !taskKey) {
        throw new Error("Plan ID and task key are required");
      }
      // A retry runs with the plan on screen by then; refuse it for another plan
      keepSaveInItsPlan(data, planId);

      const baseRequest: CreateWishRequest<T> = {
        planId,
        taskKey,
        title: data.title,
        notes: data.notes,
        metadata: data.metadata,
        metadataSchema: data.metadataSchema,
      };

      // Encrypt sensitive fields. Throws while the plan's key is loading,
      // so nothing is ever sent unencrypted.
      const saveDEK = dekForSave(crypto);
      const request = (
        saveDEK
          ? {
              ...baseRequest,
              ...(await encryptForCreate(
                {
                  title: data.title,
                  notes: data.notes,
                  metadata: data.metadata,
                },
                saveDEK,
              )),
            }
          : baseRequest
      ) as unknown as CreateWishRequest;

      return unansweredCreates.createOnce<Wish>({
        planId,
        item: data,
        list: async () =>
          Promise.all(
            (await wishes.listByTaskKey(planId, taskKey)).map((existing) =>
              decryptIfEncrypted(existing, saveDEK).catch((error) => {
                logger.error("Couldn't read an item while saving", error);
                return existing;
              }),
            ),
          ),
        create: async () => {
          // Client-side quota check to provide immediate feedback
          if (!canCreate("wishes")) {
            const quota = getQuotaInfo("wishes");
            throw new WishQuotaExceededError(
              quota?.limit ?? 0,
              quota?.current ?? 0,
            );
          }
          return wishes.create(request).catch(rethrowWishQuota);
        },
        update: (id) => wishes.update(planId, id, toUpdateRequest(request)),
      });
    },
    onMutate: async (data) => {
      if (!planId || !taskKey) return {};

      // Cancel any outgoing refetches
      await queryClient.cancelQueries({
        queryKey: queryKeys.wishes.byTaskKey(planId, taskKey),
      });
      await queryClient.cancelQueries({
        queryKey: queryKeys.entitlements.current(),
      });

      // Snapshot the previous values
      const previousWishes = queryClient.getQueryData<Wish<T>[]>(
        queryKeys.wishes.byTaskKey(planId, taskKey),
      );
      const previousEntitlements = queryClient.getQueryData<EntitlementInfo>(
        queryKeys.entitlements.current(),
      );

      // Create optimistic wish with temporary ID
      const optimisticWish: Wish<T> = {
        id: `temp-${Date.now()}`,
        planId,
        taskKey,
        title: data.title ?? null,
        notes: data.notes ?? null,
        sortOrder: (previousWishes?.length ?? 0) + 1,
        metadata: data.metadata as T,
        metadataSchema: data.metadataSchema,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      // Optimistically add wish to cache
      queryClient.setQueryData<Wish<T>[]>(
        queryKeys.wishes.byTaskKey(planId, taskKey),
        [...(previousWishes ?? []), optimisticWish],
      );

      // Optimistically increment quota
      queryClient.setQueryData<EntitlementInfo>(
        queryKeys.entitlements.current(),
        updateWishesQuota(previousEntitlements, 1),
      );

      return { previousWishes, previousEntitlements };
    },
    onError: (
      err,
      _data,
      context:
        | { previousWishes?: Wish<T>[]; previousEntitlements?: EntitlementInfo }
        | undefined,
    ) => {
      if (!planId || !taskKey) return;

      // Refused after a plan switch: undo the optimistic wish in the plan
      // the save was started for, and leave the plan on screen alone.
      if (err instanceof PlanChangedError) {
        const startedForKey = queryKeys.wishes.byTaskKey(
          err.startedForPlanId,
          taskKey,
        );
        if (context?.previousWishes) {
          queryClient.setQueryData(startedForKey, context.previousWishes);
        }
        queryClient.invalidateQueries({ queryKey: startedForKey });
        return;
      }

      // Rollback wishes on error
      if (context?.previousWishes) {
        queryClient.setQueryData(
          queryKeys.wishes.byTaskKey(planId, taskKey),
          context.previousWishes,
        );
      }

      // Rollback entitlements on error
      if (context?.previousEntitlements) {
        queryClient.setQueryData(
          queryKeys.entitlements.current(),
          context.previousEntitlements,
        );
      }
    },
    onSuccess: async (newWish) => {
      if (!planId || !taskKey) return;

      // Replace optimistic wish (with temp ID) with the real one. The server
      // returns encrypted fields while this cache holds decrypted wishes, so
      // decrypt first; caching ciphertext made the form show no saved
      // choices until a refetch. If decryption fails, refetch instead (the
      // counts below are still updated).
      let cachedWish: Wish<T> | null = null;
      try {
        cachedWish = await decryptIfEncrypted(
          newWish as Wish<T>,
          crypto?.activeDEK,
        );
      } catch (error) {
        logger.error("Failed to decrypt created wish for cache", error);
        queryClient.invalidateQueries({
          queryKey: queryKeys.wishes.byTaskKey(planId, taskKey),
        });
      }
      const decryptedWish = cachedWish;
      if (decryptedWish) {
        queryClient.setQueryData<Wish<T>[]>(
          queryKeys.wishes.byTaskKey(planId, taskKey),
          (old) => {
            if (!old) return [decryptedWish];
            // Remove the temp wish (and any copy a refetch already added),
            // then add the real one
            return [
              ...old.filter(
                (w) => !w.id.startsWith("temp-") && w.id !== decryptedWish.id,
              ),
              decryptedWish,
            ];
          },
        );
      }

      // Update counts cache directly
      queryClient.setQueryData<Record<string, number>>(
        queryKeys.wishes.counts(planId),
        (old) => {
          if (!old) return { [taskKey]: 1 };
          return { ...old, [taskKey]: (old[taskKey] || 0) + 1 };
        },
      );

      // Update all wishes cache. It holds raw server wishes (its query
      // function doesn't decrypt), so the raw response belongs here.
      queryClient.setQueryData<Wish[]>(queryKeys.wishes.all(planId), (old) => {
        if (!old) return [newWish as Wish];
        return [
          ...old.filter((w) => !w.id.startsWith("temp-")),
          newWish as Wish,
        ];
      });
    },
    onSettled: (_data, error) => {
      if (!planId || !taskKey) return;

      // Background refresh to ensure everything is in sync (includes plan entitlements)
      queryClient.invalidateQueries({
        queryKey: queryKeys.entitlements.all(),
      });

      // Auto-set progress to "in_progress" on first wish creation (fire-and-forget)
      if (!error) {
        setIfNew(taskKey);
      }
    },
  });

  /** Whether a saved wish came from a create whose answer got lost */
  const isOwnUnanswered = useCallback(
    (item: Wish) => unansweredCreates.includes(item.planId, item),
    [unansweredCreates],
  );

  return { ...mutation, isOwnUnanswered };
}

/**
 * Hook for updating an existing wish with optimistic updates
 *
 * @param taskKey - The task key for the wish
 * @returns Mutation object with mutate/mutateAsync functions
 *
 * @example
 * ```tsx
 * const updateWish = useUpdateWish('wishes.carePrefs.whatMatters');
 *
 * await updateWish.mutateAsync({
 *   wishId: 'wish-123',
 *   data: { metadata: { values: ['comfort', 'dignity'] } }
 * });
 * ```
 */
export function useUpdateWish<T = Record<string, unknown>>(
  taskKey: string | undefined,
) {
  const queryClient = useQueryClient();
  const { planId, isReadOnly } = usePlan();
  const { wishes } = useApi();
  const crypto = useOptionalCrypto();

  return useMutation({
    mutationKey: mutationKeys.planContent(planId, "wishes.update"),
    mutationFn: async ({
      wishId,
      data,
    }: {
      wishId: string;
      data: UpdateWishData<T>;
    }) => {
      if (isReadOnly) {
        throw new Error("This plan is read-only");
      }
      if (!planId) {
        throw new Error("Plan ID is required");
      }

      const baseRequest: UpdateWishRequest<T> = {
        title: data.title,
        notes: data.notes,
        metadata: data.metadata,
        metadataSchema: data.metadataSchema,
      };

      // Encrypt sensitive fields. Throws while the plan's key is loading,
      // so nothing is ever sent unencrypted.
      const saveDEK = dekForSave(crypto);
      if (saveDEK) {
        const currentWishes = queryClient.getQueryData<Wish<T>[]>(
          queryKeys.wishes.byTaskKey(planId, taskKey!),
        );
        const currentWish = currentWishes?.find((w) => w.id === wishId);
        if (!currentWish) {
          throw new Error(
            `Cannot encrypt update: wish ${wishId} not found in cache. The wish must be loaded before updating.`,
          );
        }
        const currentMetadata = currentWish.metadata;

        const encrypted = await encryptForUpdate(
          { title: data.title, notes: data.notes, metadata: data.metadata },
          currentMetadata,
          saveDEK,
        );
        return wishes.update(planId, wishId, {
          ...baseRequest,
          ...encrypted,
        } as unknown as UpdateWishRequest);
      }

      return wishes.update<T>(planId, wishId, baseRequest);
    },
    onMutate: async ({ wishId, data }) => {
      if (!planId || !taskKey) return {};

      // Cancel any outgoing refetches
      await queryClient.cancelQueries({
        queryKey: queryKeys.wishes.byTaskKey(planId, taskKey),
      });

      // Snapshot the previous value
      const previousWishes = queryClient.getQueryData<Wish<T>[]>(
        queryKeys.wishes.byTaskKey(planId, taskKey),
      );

      // Optimistically update the cache
      if (previousWishes) {
        queryClient.setQueryData<Wish<T>[]>(
          queryKeys.wishes.byTaskKey(planId, taskKey),
          previousWishes.map((wish) =>
            wish.id === wishId
              ? {
                  ...wish,
                  ...(data.title !== undefined && { title: data.title }),
                  ...(data.notes !== undefined && { notes: data.notes }),
                  ...(data.metadata && {
                    metadata: { ...wish.metadata, ...data.metadata },
                  }),
                  ...(data.metadataSchema && {
                    metadataSchema: data.metadataSchema,
                  }),
                  updatedAt: new Date().toISOString(),
                }
              : wish,
          ),
        );
      }

      return { previousWishes };
    },
    onError: (
      _err,
      _variables,
      context: { previousWishes?: Wish<T>[] } | undefined,
    ) => {
      if (!planId || !taskKey || !context?.previousWishes) return;

      // Rollback on error
      queryClient.setQueryData(
        queryKeys.wishes.byTaskKey(planId, taskKey),
        context.previousWishes,
      );
    },
    onSuccess: async (updatedWish, variables) => {
      if (!planId || !taskKey) return;

      // Update the task and single-wish caches with the server response. The
      // server returns encrypted fields while these caches hold decrypted
      // wishes, so decrypt first; caching ciphertext made the form show no
      // saved choices until a refetch. If decryption fails, refetch instead.
      let cachedWish: Wish<T>;
      try {
        cachedWish = await decryptIfEncrypted(
          updatedWish as Wish<T>,
          crypto?.activeDEK,
        );
      } catch (error) {
        logger.error("Failed to decrypt updated wish for cache", error);
        queryClient.invalidateQueries({
          queryKey: queryKeys.wishes.byTaskKey(planId, taskKey),
        });
        queryClient.invalidateQueries({
          queryKey: queryKeys.wishes.single(planId, variables.wishId),
        });
        return;
      }
      queryClient.setQueryData<Wish<T>[]>(
        queryKeys.wishes.byTaskKey(planId, taskKey),
        (old) => {
          if (!old) return [cachedWish];
          return old.map((w) => (w.id === variables.wishId ? cachedWish : w));
        },
      );

      queryClient.setQueryData(
        queryKeys.wishes.single(planId, variables.wishId),
        cachedWish,
      );

      // Update all wishes cache. It holds raw server wishes (its query
      // function doesn't decrypt), so the raw response belongs here.
      queryClient.setQueryData<Wish[]>(queryKeys.wishes.all(planId), (old) => {
        if (!old) return [updatedWish as Wish];
        return old.map((w) =>
          w.id === variables.wishId ? (updatedWish as Wish) : w,
        );
      });
    },
  });
}

/**
 * Hook for deleting a wish with optimistic updates
 *
 * @param taskKey - The task key for the wish
 * @returns Mutation object with mutate/mutateAsync functions
 *
 * @example
 * ```tsx
 * const deleteWish = useDeleteWish('wishes.carePrefs.whatMatters');
 *
 * await deleteWish.mutateAsync('wish-123');
 * ```
 */
export function useDeleteWish<T = Record<string, unknown>>(
  taskKey: string | undefined,
) {
  const queryClient = useQueryClient();
  const { planId, isReadOnly } = usePlan();
  const { wishes } = useApi();

  return useMutation({
    mutationKey: mutationKeys.planContent(planId, "wishes.delete"),
    mutationFn: (wishId: string) => {
      if (isReadOnly) {
        throw new Error("This plan is read-only");
      }
      if (!planId) {
        throw new Error("Plan ID is required");
      }

      return wishes.delete(planId, wishId);
    },
    onMutate: async (wishId) => {
      if (!planId || !taskKey) return {};

      // Cancel any outgoing refetches
      await queryClient.cancelQueries({
        queryKey: queryKeys.wishes.byTaskKey(planId, taskKey),
      });
      await queryClient.cancelQueries({
        queryKey: queryKeys.entitlements.current(),
      });

      // Snapshot the previous values
      const previousWishes = queryClient.getQueryData<Wish<T>[]>(
        queryKeys.wishes.byTaskKey(planId, taskKey),
      );
      const previousEntitlements = queryClient.getQueryData<EntitlementInfo>(
        queryKeys.entitlements.current(),
      );

      // Optimistically remove wish from cache
      if (previousWishes) {
        queryClient.setQueryData<Wish<T>[]>(
          queryKeys.wishes.byTaskKey(planId, taskKey),
          previousWishes.filter((wish) => wish.id !== wishId),
        );
      }

      // Optimistically decrement quota
      queryClient.setQueryData<EntitlementInfo>(
        queryKeys.entitlements.current(),
        updateWishesQuota(previousEntitlements, -1),
      );

      return { previousWishes, previousEntitlements };
    },
    onError: (_err, _wishId, context) => {
      if (!planId || !taskKey) return;

      // Rollback wishes on error
      if (context?.previousWishes) {
        queryClient.setQueryData(
          queryKeys.wishes.byTaskKey(planId, taskKey),
          context.previousWishes,
        );
      }

      // Rollback entitlements on error
      if (context?.previousEntitlements) {
        queryClient.setQueryData(
          queryKeys.entitlements.current(),
          context.previousEntitlements,
        );
      }
    },
    onSuccess: (_data, wishId) => {
      if (!planId || !taskKey) return;

      // Update counts cache directly (decrement)
      queryClient.setQueryData<Record<string, number>>(
        queryKeys.wishes.counts(planId),
        (old) => {
          if (!old) return {};
          const newCount = Math.max(0, (old[taskKey] || 0) - 1);
          return { ...old, [taskKey]: newCount };
        },
      );

      // Remove from all wishes cache
      queryClient.setQueryData<Wish[]>(queryKeys.wishes.all(planId), (old) => {
        if (!old) return [];
        return old.filter((w) => w.id !== wishId);
      });

      // Remove single wish from cache
      queryClient.removeQueries({
        queryKey: queryKeys.wishes.single(planId, wishId),
      });
    },
    onSettled: () => {
      if (!planId || !taskKey) return;

      // Background refresh entitlements to ensure quota is accurate (includes plan)
      queryClient.invalidateQueries({
        queryKey: queryKeys.entitlements.all(),
      });
    },
  });
}
