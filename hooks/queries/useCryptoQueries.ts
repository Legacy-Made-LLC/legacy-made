/**
 * Crypto Query Hooks
 *
 * TanStack Query hooks for E2EE key management.
 * These replace the manual state/refs/effects in CryptoProvider with reactive queries.
 */

import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { useApi } from "@/api";
import { ApiClientError } from "@/api/errors";
import { getDeviceLabel } from "@/lib/crypto/deviceLabel";
import {
  getKeyVersion,
  getPrivateKey,
  hasEncryptionKeys,
  importDEK,
  unwrapDEK,
} from "@/lib/crypto/keys";
import {
  keepRecoveredPlanDEKs,
  PlanKeyHeldElsewhereError,
  prepareDeviceKeyForRecovery,
  resolveOwnedPlanDEK,
  setUpPlanEncryption,
  uploadOwnDeviceCopy,
} from "@/lib/crypto/planKeys";
import type {
  KeyBackupStatus,
  RecoveryDocumentStatus,
} from "@/lib/crypto/types";
import { buildEscrowStatus, getEscrowPlanStatuses } from "@/lib/escrowPlans";
import { logger } from "@/lib/logger";
import { queryKeys } from "@/lib/queryKeys";
import { withoutUnsavedDocuments } from "@/lib/unsavedRecoveryDocument";

// ============================================================================
// Queries
// ============================================================================

export function getHasEncryptionKeysQueryOptions(
  userId: string | null | undefined,
) {
  return queryOptions({
    queryKey: queryKeys.crypto.hasKeys(userId!),
    queryFn: () => hasEncryptionKeys(userId!),
    enabled: !!userId,
    staleTime: Infinity,
  });
}

/**
 * Query whether this device has its own key pair in SecureStore.
 * staleTime: Infinity — only changes when we explicitly mutate.
 */
export function useHasEncryptionKeysQuery(userId: string | null | undefined) {
  return useQuery(getHasEncryptionKeysQueryOptions(userId));
}

/**
 * Query the DEK of a plan the user owns (see resolveOwnedPlanDEK).
 *
 * - Resolves to null when this device can't unlock the plan yet.
 * - Errors (and retries) when the server can't be reached.
 * - structuralSharing: false because CryptoKey is an opaque object.
 *
 * @param isOldestOwnedPlan whether `planId` is the oldest plan the user owns
 */
export function useOwnedPlanDEKQuery(
  userId: string | null | undefined,
  planId: string | null | undefined,
  isOldestOwnedPlan: boolean,
) {
  const { keys, entries, wishes, messages } = useApi();
  return useQuery({
    queryKey: queryKeys.crypto.planDek(userId!, planId!),
    queryFn: () =>
      resolveOwnedPlanDEK({
        userId: userId!,
        planId: planId!,
        isOldestOwnedPlan,
        keys,
        content: { entries, wishes, messages },
      }),
    enabled: !!userId && !!planId,
    staleTime: Infinity,
    structuralSharing: false,
  });
}

/**
 * Query the server-assigned key version from SecureStore.
 */
export function useKeyVersionQuery(
  userId: string | null | undefined,
  isReady: boolean,
) {
  return useQuery({
    queryKey: queryKeys.crypto.keyVersion(userId!),
    queryFn: () => getKeyVersion(userId!),
    enabled: !!userId && isReady,
    staleTime: Infinity,
  });
}

/**
 * Query the plan's E2EE status from the server.
 * Only enabled when this device has no DEK for the plan, to tell a plan that
 * needs recovery from one that was never set up.
 */
export function usePlanE2EEStatusQuery(
  planId: string | null | undefined,
  shouldCheck: boolean,
) {
  const { keys } = useApi();
  return useQuery({
    queryKey: queryKeys.crypto.e2eeStatus(planId!),
    queryFn: () => keys.getPlanE2EEStatus(planId!),
    enabled: !!planId && shouldCheck,
  });
}

/** How long "is this plan's key on this device" is believed: 5 minutes. */
const PLAN_KEY_ON_DEVICE_STALE_MS = 5 * 60 * 1000;

/**
 * Query whether this device holds the key of a plan the user owns, without
 * keeping the key in the query cache.
 *
 * Used where an action needs the key but the plan isn't the open one, e.g.
 * turning Legacy Made recovery on for a plan from its switch.
 *
 * The answer is kept for PLAN_KEY_ON_DEVICE_STALE_MS, because the check can
 * read the plan's items from the server and store a key:
 * - A key reaches this device through device linking or a recovery, and
 *   both refresh this query when they finish (completeRecovery and
 *   invalidateKeyQueries), so the answer doesn't wait on the stale time.
 * - A try to turn recovery on that finds no key sets the answer to false
 *   (see useSetPlanEscrowMutation).
 *
 * @param isOldestOwnedPlan whether `planId` is the oldest plan the user owns
 * @param isNeeded false skips the check (it can read from the server)
 * @returns data is true when the plan can be unlocked here; the query errors
 *   when the server can't be reached
 */
export function usePlanKeyOnDeviceQuery(
  userId: string | null | undefined,
  planId: string,
  isOldestOwnedPlan: boolean,
  isNeeded: boolean,
) {
  const { keys, entries, wishes, messages } = useApi();
  return useQuery({
    queryKey: queryKeys.crypto.planKeyOnDevice(userId!, planId),
    queryFn: async (): Promise<boolean> => {
      const dek = await resolveOwnedPlanDEK({
        userId: userId!,
        planId,
        isOldestOwnedPlan,
        keys,
        content: { entries, wishes, messages },
      });
      return dek !== null;
    },
    enabled: !!userId && isNeeded,
    staleTime: PLAN_KEY_ON_DEVICE_STALE_MS,
  });
}

/**
 * Query backup status (escrow + recovery document) across the user's plans.
 * Server DEK records are the single source of truth.
 * Also fetches recovery events to populate `removedAt` for revoked methods.
 *
 * - Escrow (Legacy Made recovery) is reported plan by plan: each plan has
 *   its own switch.
 * - The recovery document lists the plans it doesn't open.
 *
 * @param planIds ids of the plans the user owns
 */
export function useBackupStatusQuery(planIds: string[], isReady: boolean) {
  const { keys } = useApi();
  return useQuery({
    queryKey: queryKeys.crypto.backupStatus(planIds),
    queryFn: async (): Promise<KeyBackupStatus> => {
      // Let network errors propagate so TanStack Query retries and stays
      // in loading/error state rather than returning a false "not configured".
      const [allDekRecords, recoveryEvents] = await Promise.all([
        keys.listDeks(),
        // Events only add the "removed on" dates, so the status still loads
        // without them.
        keys.listRecoveryEvents().catch((error) => {
          logger.error("E2EE: Couldn't load recovery events", error);
          return [];
        }),
      ]);
      const dekRecords = withoutUnsavedDocuments(allDekRecords);

      /** When the newest event of a type happened, or null */
      const latestEventAt = (eventType: string): string | null =>
        recoveryEvents
          .filter((event) => event.eventType === eventType)
          .sort(
            (a, b) =>
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
          )[0]?.createdAt ?? null;

      /** The recovery document's state from the `recovery` DEK copies */
      const recoveryDocumentStatus = (): RecoveryDocumentStatus => {
        const copies = dekRecords.filter(
          (record) =>
            record.dekType === "recovery" && planIds.includes(record.planId),
        );
        if (copies.length === 0) {
          return {
            configured: false,
            createdAt: null,
            removedAt: latestEventAt("recovery_key_deregistered"),
            uncoveredPlanIds: [],
          };
        }
        const coveredPlanIds = new Set(copies.map((copy) => copy.planId));
        return {
          configured: true,
          createdAt: copies[0].createdAt,
          removedAt: null,
          uncoveredPlanIds: planIds.filter((id) => !coveredPlanIds.has(id)),
        };
      };

      return {
        escrow: buildEscrowStatus(
          getEscrowPlanStatuses(planIds, dekRecords),
          latestEventAt("escrow_revoked"),
        ),
        recoveryPhrase: recoveryDocumentStatus(),
      };
    },
    enabled: planIds.length > 0 && isReady,
  });
}

/**
 * Query a shared plan's DEK — fetch from server and unwrap with our private key.
 * structuralSharing: false because CryptoKey is an opaque object.
 */
export function useSharedPlanDEKQuery(
  planId: string | null | undefined,
  ownerId: string | null | undefined,
  userId: string | null | undefined,
  shouldFetch: boolean,
) {
  const { keys } = useApi();
  return useQuery({
    queryKey: queryKeys.crypto.sharedDEK(planId!, ownerId!),
    queryFn: async (): Promise<CryptoKey | null> => {
      const dekRecords = await keys.getMyDeks(planId!, ownerId!);
      if (!dekRecords || dekRecords.length === 0) return null;

      const myKeyVersion = await getKeyVersion(userId!);
      if (!myKeyVersion) return null; // No local keyVersion = can't unwrap
      const matchingDek = dekRecords.find((d) => d.keyVersion === myKeyVersion);
      if (!matchingDek) return null;

      const privateKey = await getPrivateKey(userId!);
      if (!privateKey) return null;

      return unwrapDEK(matchingDek.encryptedDek, privateKey);
    },
    enabled: !!planId && !!ownerId && !!userId && shouldFetch,
    staleTime: Infinity,
    structuralSharing: false,
  });
}

// ============================================================================
// Server key sync
// ============================================================================

/**
 * Query the server's key records for the current user.
 * Used to verify that locally-stored keys are actually registered on the backend.
 * Only runs once per app launch (staleTime: Infinity) after crypto is ready.
 */
export function useServerKeysQuery(
  userId: string | null | undefined,
  isReady: boolean,
  localKeyVersion: number | null | undefined,
) {
  const { keys } = useApi();
  return useQuery({
    queryKey: queryKeys.crypto.serverKeys(userId!),
    queryFn: () => keys.getMyKeys(),
    enabled: !!userId && isReady && localKeyVersion != null,
    staleTime: Infinity,
  });
}

/** Refresh everything derived from this device's keys and plan DEKs. */
function invalidateKeyQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  userId: string,
) {
  queryClient.invalidateQueries({ queryKey: queryKeys.crypto.hasKeys(userId) });
  queryClient.invalidateQueries({
    queryKey: queryKeys.crypto.planDeks(userId),
  });
  queryClient.invalidateQueries({
    queryKey: queryKeys.crypto.planKeysOnDevice(userId),
  });
  queryClient.invalidateQueries({
    queryKey: queryKeys.crypto.keyVersion(userId),
  });
  queryClient.invalidateQueries({
    queryKey: queryKeys.crypto.serverKeys(userId),
  });
  queryClient.invalidateQueries({
    queryKey: queryKeys.crypto.deviceKeys(userId),
  });
}

/**
 * After setup found that another device holds the plan's DEK: this device's
 * own DEK for the plan is gone, so show the plan as one that needs recovery.
 *
 * The cached DEK is cleared at once (not just invalidated), so nothing can
 * use it, or try to upload it again, while the queries refetch.
 */
function showPlanAsNeedingRecovery(
  queryClient: ReturnType<typeof useQueryClient>,
  userId: string,
  planId: string,
) {
  queryClient.setQueryData(queryKeys.crypto.planDek(userId, planId), null);
  queryClient.invalidateQueries({
    queryKey: queryKeys.crypto.e2eeStatus(planId),
  });
  invalidateKeyQueries(queryClient, userId);
}

/**
 * Mutation: re-register a locally-stored key with the server.
 * Used when keys exist locally and work for encrypt/decrypt, but the
 * server has no matching key record (e.g., network failure during initial
 * setup that was partially saved locally).
 */
export function useKeySyncMutation() {
  const queryClient = useQueryClient();
  const { keys, entries, wishes, messages } = useApi();

  return useMutation({
    mutationFn: async ({
      dek,
      planId,
      userId,
    }: {
      dek: CryptoKey;
      planId: string;
      userId: string;
    }) => {
      logger.info(
        "E2EE: Key sync — local keys not found on server, re-registering...",
      );
      await setUpPlanEncryption({
        userId,
        planId,
        keys,
        existingDEK: dek,
        // So a DEK this device holds isn't replaced by a different server
        // copy when it opens the plan's data.
        content: { entries, wishes, messages },
      });
      logger.info("E2EE: Key sync complete");
    },
    onSuccess: (_data, { userId }) => {
      invalidateKeyQueries(queryClient, userId);
    },
    onError: (error, { userId, planId }) => {
      logger.error("E2EE: Key sync failed", error);
      if (error instanceof PlanKeyHeldElsewhereError) {
        showPlanAsNeedingRecovery(queryClient, userId, planId);
      }
    },
  });
}

/**
 * Mutation: upload this device's copy of a plan's DEK when the server lacks
 * it (see uploadOwnDeviceCopy).
 */
export function useDeviceCopySyncMutation() {
  const { keys } = useApi();

  return useMutation({
    mutationFn: async ({
      dek,
      planId,
      userId,
    }: {
      dek: CryptoKey;
      planId: string;
      userId: string;
    }) => {
      const uploaded = await uploadOwnDeviceCopy({
        userId,
        planId,
        dek,
        keys,
      });
      if (uploaded) {
        logger.info("E2EE: Uploaded this device's missing key copy");
      }
    },
    onError: (error) => {
      logger.error("E2EE: Couldn't upload this device's key copy", error);
    },
  });
}

// ============================================================================
// Mutations
// ============================================================================

/**
 * Mutation: give a plan its DEK and enable E2EE (see setUpPlanEncryption).
 * Used for a plan that has no DEK yet, which today is an account's first plan.
 */
export function useSetupKeysMutation() {
  const queryClient = useQueryClient();
  const { keys } = useApi();

  return useMutation({
    mutationFn: async ({
      planId,
      userId,
    }: {
      planId: string;
      userId: string;
    }) => {
      logger.info("E2EE: Setting up encryption for plan...");
      try {
        await setUpPlanEncryption({ userId, planId, keys });
        logger.info("E2EE: Setup complete");
      } catch (uploadError) {
        if (uploadError instanceof PlanKeyHeldElsewhereError) {
          // Another device set the plan up first. This device made no key;
          // onSuccess refetches, and the plan shows as needing recovery.
          logger.info("E2EE: Another device holds this plan's key");
          return;
        }
        // Setup failed — the DEK is still usable locally.
        // retrySetupMutation will catch this on next cycle via keyVersion === null.
        logger.error("E2EE: Failed to complete setup", uploadError);
      }
    },
    onSuccess: (_data, { userId, planId }) => {
      invalidateKeyQueries(queryClient, userId);
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.e2eeStatus(planId),
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.plan.owned() });
    },
  });
}

/**
 * Mutation: retry backend setup when the plan's DEK exists locally but this
 * device has no key version (the first upload failed).
 */
export function useRetrySetupMutation() {
  const queryClient = useQueryClient();
  const { keys, entries, wishes, messages } = useApi();

  return useMutation({
    mutationFn: async ({
      dek,
      planId,
      userId,
    }: {
      dek: CryptoKey;
      planId: string;
      userId: string;
    }) => {
      await setUpPlanEncryption({
        userId,
        planId,
        keys,
        existingDEK: dek,
        // So a DEK this device holds isn't replaced by a different server
        // copy when it opens the plan's data.
        content: { entries, wishes, messages },
      });
      logger.info("E2EE: Setup retry succeeded");
    },
    onSuccess: (_data, { userId, planId }) => {
      // Setup may have replaced this device's DEK with the copy the server
      // already held for it, so the plan's DEK is read again too.
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.planDek(userId, planId),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.keyVersion(userId),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.deviceKeys(userId),
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.plan.owned() });
    },
    onError: (error, { userId, planId }) => {
      logger.error("E2EE: Setup retry failed", error);
      if (error instanceof PlanKeyHeldElsewhereError) {
        showPlanAsNeedingRecovery(queryClient, userId, planId);
      }
    },
  });
}

/** What an escrow recovery (Legacy Made recovery) brought back. */
export interface EscrowRecoveryResult {
  /**
   * Ids of the owned plans whose DEK escrow put on this device. An owned
   * plan in neither list has no escrow copy, or its recovery failed.
   */
  restoredPlanIds: string[];
  /**
   * Ids of the owned plans where this device kept the DEK it already held,
   * because the escrow copy was a different key and the plan's data opens
   * with the device's. The two lists are never both empty.
   */
  keptOwnKeyPlanIds: string[];
}

/**
 * Mutation: recover plan DEKs from KMS escrow onto this device.
 *
 * Tries every plan given and keeps the ones that have an escrow copy.
 *
 * @returns the plans recovered, and the plans where the device kept the key
 *   it already held (see keepRecoveredPlanDEKs)
 * @throws when none of the plans could be recovered
 */
export function useEscrowRecoveryMutation() {
  const queryClient = useQueryClient();
  const { keys, entries, wishes, messages } = useApi();

  return useMutation({
    mutationFn: async ({
      planIds,
      oldestPlanId,
      userId,
    }: {
      /** The plans the user owns */
      planIds: string[];
      /** The oldest of them */
      oldestPlanId: string | null;
      userId: string;
    }): Promise<EscrowRecoveryResult> => {
      // Step 1: the device key the recovered DEKs will be wrapped for.
      const device = await prepareDeviceKeyForRecovery(userId, keys);

      // Step 2: ask escrow for each plan's DEK.
      const recovered: { planId: string; dek: CryptoKey }[] = [];
      let lastError: unknown = null;
      for (const planId of planIds) {
        try {
          const response = await keys.recoverFromEscrow({
            planId,
            newPublicKey: device.publicKeyB64,
            deviceLabel: getDeviceLabel("recovered"),
          });
          recovered.push({
            planId,
            dek: await importDEK(response.dekPlaintext),
          });
        } catch (error) {
          lastError = error;
          const noEscrowCopy =
            error instanceof ApiClientError && error.statusCode === 404;
          if (!noEscrowCopy) {
            logger.error("E2EE: Escrow recovery failed for a plan", error);
          }
        }
      }
      if (recovered.length === 0) {
        throw lastError ?? new Error("No plans to recover");
      }

      // Step 3: keep the device key, then each recovered DEK.
      const kept = await keepRecoveredPlanDEKs(recovered, {
        userId,
        oldestPlanId,
        device,
        keys,
        content: { entries, wishes, messages },
      });

      logger.info("E2EE: Keys recovered from escrow", {
        adopted: kept.adoptedPlanIds.length,
        keptOwnKey: kept.keptOwnKeyPlanIds.length,
        failed: kept.failedPlanIds.length,
      });
      return {
        restoredPlanIds: kept.adoptedPlanIds,
        keptOwnKeyPlanIds: kept.keptOwnKeyPlanIds,
      };
    },
    onSuccess: (_data, { userId }) => {
      invalidateKeyQueries(queryClient, userId);
    },
  });
}
