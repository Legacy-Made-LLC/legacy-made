/**
 * CryptoProvider - React context for E2EE key management
 *
 * Each plan has its own DEK. The provider works with two plans at a time:
 * - the owned plan in use (`activeOwnedPlanId`): its DEK is `dekCryptoKey`,
 *   and setup, key sync and recovery detection run for it;
 * - the shared plan being viewed, if any: its DEK replaces it as `activeDEK`.
 *
 * Uses TanStack Query for reactive key initialization:
 * - the owned plan's DEK is a query (see resolveOwnedPlanDEK) with retries
 * - Initialization logic is reactive derivations from query state
 * - Invalidating the plan DEK queries safely re-triggers the init flow
 */

import { useApi } from "@/api";
import { usePlan } from "@/data/PlanProvider";
import {
  useBackupStatusQuery,
  useDeviceCopySyncMutation,
  useEscrowRecoveryMutation,
  useHasEncryptionKeysQuery,
  useKeySyncMutation,
  useKeyVersionQuery,
  useOwnedPlanDEKQuery,
  usePlanE2EEStatusQuery,
  useRetrySetupMutation,
  useServerKeysQuery,
  useSetupKeysMutation,
  useSharedPlanDEKQuery,
} from "@/hooks/queries/useCryptoQueries";
import { logger } from "@/lib/logger";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@clerk/expo";
import { useQueryClient } from "@tanstack/react-query";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { AppState, type AppStateStatus } from "react-native";

import { decryptString, encryptString } from "./aes";
import { decryptDownloadedFile, encryptFileForUpload } from "./fileEncryption";
import { getKeyVersion, getPrivateKey, unwrapDEK } from "./keys";
import type { EncryptedPayload, KeyBackupStatus } from "./types";

interface CryptoContextType {
  /** Whether the DEK of the owned plan in use is loaded and ready */
  isReady: boolean;
  /** Whether key initialization is in progress */
  isLoading: boolean;
  /** In-memory DEK of the owned plan in use (null if not ready) */
  dekCryptoKey: CryptoKey | null;
  /** The DEK to use for the active plan (the owned plan's or the shared plan's) */
  activeDEK: CryptoKey | null;
  /** True while resolving a shared plan's DEK */
  isActiveDEKLoading: boolean;
  /**
   * Whether the content of the plan on screen can be fetched and decrypted.
   * - An owned plan: its DEK is loaded (`isReady`).
   * - A shared plan: the lookup for its DEK has finished. That doesn't wait
   *   on a DEK of the user's own, so someone who owns no plan can read a
   *   plan shared with them.
   */
  isActivePlanReady: boolean;
  /** True when viewing a shared plan but no DEK exists for the contact */
  sharedPlanDEKUnavailable: boolean;
  /**
   * True when the owned plan in use is encrypted but this device has no DEK
   * for it (a new device, or a plan added elsewhere that never reached it)
   */
  needsRecovery: boolean;
  /** Encrypt a plaintext string */
  encrypt: (plaintext: string) => Promise<EncryptedPayload>;
  /** Decrypt an encrypted payload */
  decrypt: (payload: EncryptedPayload) => Promise<string>;
  /** Encrypt file data for upload */
  encryptFile: (data: ArrayBuffer) => Promise<ArrayBuffer>;
  /** Decrypt downloaded file data */
  decryptFile: (data: ArrayBuffer) => Promise<ArrayBuffer>;
  /** Current backup status */
  backupStatus: KeyBackupStatus;
  /** Whether the backup status query has successfully loaded (false while loading or errored) */
  backupStatusLoaded: boolean;
  /**
   * Whether `backupStatus` holds a status read from the server:
   * - "ready": it does. Stays "ready" when a later refresh fails, because
   *   the status from the last good read is kept.
   * - "failed": the read failed and there is nothing to show.
   * - "loading": not read yet.
   */
  backupStatusState: BackupStatusState;
  /** Get the DEK for a shared plan (unwrap with our private key) */
  getSharedPlanDEK: (
    planId: string,
    ownerId: string,
  ) => Promise<CryptoKey | null>;
  /**
   * Recover the DEKs of every owned plan that has an escrow copy.
   * @returns which plans were recovered, or null when none could be
   */
  recoverFromEscrow: () => Promise<EscrowRecoveryResult | null>;
  /** Clear cached shared plan DEK (e.g. on revocation) */
  clearSharedDEKCache: (planId: string) => void;
  /** Complete recovery — reload the plan DEKs from SecureStore and mark ready */
  completeRecovery: () => Promise<void>;
}

/** What an escrow recovery (Legacy Made recovery) brought back. */
export interface EscrowRecoveryResult {
  /**
   * Ids of the owned plans whose DEK is now on this device; never empty.
   * An owned plan that isn't listed has no escrow copy, or its recovery
   * failed.
   */
  restoredPlanIds: string[];
}

/** See `backupStatusState` on the crypto context. */
export type BackupStatusState = "loading" | "ready" | "failed";

const CryptoContext = createContext<CryptoContextType | null>(null);

/** Backup status before the query has loaded. */
const NO_BACKUPS: KeyBackupStatus = {
  escrow: {
    configured: false,
    createdAt: null,
    removedAt: null,
    plans: [],
  },
  recoveryPhrase: {
    configured: false,
    createdAt: null,
    removedAt: null,
    uncoveredPlanIds: [],
  },
};

interface CryptoProviderProps {
  children: ReactNode;
}

export function CryptoProvider({ children }: CryptoProviderProps) {
  const { isSignedIn, userId } = useAuth();
  const { keys } = useApi();
  const {
    ownedPlans,
    activeOwnedPlanId,
    oldestOwnedPlanId,
    isViewingSharedPlan,
    sharedPlanInfo,
  } = usePlan();
  const queryClient = useQueryClient();

  // ── Core queries ─────────────────────────────────────────────────────

  const hasKeysQuery = useHasEncryptionKeysQuery(userId);

  const dekQuery = useOwnedPlanDEKQuery(
    userId,
    activeOwnedPlanId,
    activeOwnedPlanId !== null && activeOwnedPlanId === oldestOwnedPlanId,
  );

  // Derived: the owned plan's DEK is loaded and ready
  const isReady = dekQuery.data != null;
  const dekCryptoKey = dekQuery.data ?? null;

  // Derived: this device looked and has no DEK for the owned plan. False
  // while a refetch is running, so a recovery that just finished isn't
  // mistaken for a locked plan.
  const hasNoPlanDEK =
    dekQuery.isSuccess && !dekQuery.isFetching && dekQuery.data === null;

  const keyVersionQuery = useKeyVersionQuery(userId, isReady);

  // Verify local keys are actually registered on the server
  const serverKeysQuery = useServerKeysQuery(
    userId,
    isReady,
    keyVersionQuery.data,
  );

  // Only check E2EE status when this device has no DEK for the plan, to tell
  // a plan that needs recovery from one that was never set up.
  const e2eeStatusQuery = usePlanE2EEStatusQuery(
    activeOwnedPlanId,
    hasNoPlanDEK,
  );

  // Backup status covers every plan the user owns (not shared plans).
  const ownedPlanIds = useMemo(
    () => ownedPlans.map((plan) => plan.id),
    [ownedPlans],
  );
  const backupStatusQuery = useBackupStatusQuery(ownedPlanIds, isReady);
  const backupStatusLoaded = backupStatusQuery.isSuccess;
  const backupStatus: KeyBackupStatus = useMemo(
    () => backupStatusQuery.data ?? NO_BACKUPS,
    [backupStatusQuery.data],
  );
  const backupStatusState: BackupStatusState =
    backupStatusQuery.data !== undefined
      ? "ready"
      : backupStatusQuery.isError
        ? "failed"
        : "loading";

  // ── Shared plan DEK (via query) ──────────────────────────────────────

  const sharedDEKQuery = useSharedPlanDEKQuery(
    isViewingSharedPlan ? sharedPlanInfo?.planId : undefined,
    isViewingSharedPlan ? sharedPlanInfo?.ownerId : undefined,
    userId,
    isViewingSharedPlan && !!sharedPlanInfo,
  );

  const sharedDEK = sharedDEKQuery.data ?? null;
  const isActiveDEKLoading =
    isViewingSharedPlan && sharedPlanInfo ? sharedDEKQuery.isLoading : false;
  const sharedPlanDEKUnavailable =
    isViewingSharedPlan &&
    !!sharedPlanInfo &&
    sharedDEKQuery.isFetched &&
    sharedDEK === null;

  // The DEK to use for all encrypt/decrypt operations
  const activeDEK = isViewingSharedPlan ? sharedDEK : dekCryptoKey;

  // Whether the plan on screen can be read (see CryptoContextType)
  const isActivePlanReady = isViewingSharedPlan ? !isActiveDEKLoading : isReady;

  // ── Mutations ────────────────────────────────────────────────────────

  const setupMutation = useSetupKeysMutation();
  const retrySetupMutation = useRetrySetupMutation();
  const keySyncMutation = useKeySyncMutation();
  const keySyncMutate = keySyncMutation.mutate;
  const isKeySyncPending = keySyncMutation.isPending;
  const deviceCopySyncMutate = useDeviceCopySyncMutation().mutate;
  const escrowRecoveryMutation = useEscrowRecoveryMutation();
  const escrowRecoveryMutateAsync = escrowRecoveryMutation.mutateAsync;

  // ── Derived state ────────────────────────────────────────────────────

  const isLoading =
    (!!userId && hasKeysQuery.isLoading) ||
    dekQuery.isLoading ||
    setupMutation.isPending;

  // needsRecovery: no DEK on this device, but the plan already has E2EE
  // enabled. Suppressed while escrow recovery is in flight.
  const needsRecovery =
    !escrowRecoveryMutation.isPending &&
    hasNoPlanDEK &&
    e2eeStatusQuery.data?.e2eeEnabled === true;

  // shouldAutoSetup: no DEK on this device and the plan was never set up
  const shouldAutoSetup =
    hasNoPlanDEK &&
    e2eeStatusQuery.data?.e2eeEnabled === false &&
    !!activeOwnedPlanId &&
    !!userId;

  // ── Auto-setup effect (a plan with no DEK yet) ───────────────────────

  const setupMutate = setupMutation.mutate;
  const isSetupPending = setupMutation.isPending;
  // The plan the last setup ran for, so another plan can still be set up.
  const setUpPlanId = setupMutation.isSuccess
    ? setupMutation.variables?.planId
    : undefined;

  useEffect(() => {
    if (
      shouldAutoSetup &&
      !isSetupPending &&
      setUpPlanId !== activeOwnedPlanId
    ) {
      setupMutate({ planId: activeOwnedPlanId!, userId: userId! });
    }
  }, [
    shouldAutoSetup,
    isSetupPending,
    setUpPlanId,
    setupMutate,
    activeOwnedPlanId,
    userId,
  ]);

  // ── Retry-setup effect (incomplete backend setup) ────────────────────

  const retrySetupMutate = retrySetupMutation.mutate;
  const isRetrySetupPending = retrySetupMutation.isPending;

  useEffect(() => {
    if (
      isReady &&
      dekCryptoKey &&
      keyVersionQuery.data === null &&
      keyVersionQuery.isFetched &&
      activeOwnedPlanId &&
      userId &&
      !isRetrySetupPending
    ) {
      retrySetupMutate({
        dek: dekCryptoKey,
        planId: activeOwnedPlanId,
        userId,
      });
    }
  }, [
    isReady,
    dekCryptoKey,
    keyVersionQuery.data,
    keyVersionQuery.isFetched,
    activeOwnedPlanId,
    userId,
    isRetrySetupPending,
    retrySetupMutate,
  ]);

  // ── Server key sync (verify local keys exist on backend) ────────────

  useEffect(() => {
    if (
      isReady &&
      dekCryptoKey &&
      keyVersionQuery.data != null &&
      serverKeysQuery.isFetched &&
      serverKeysQuery.data &&
      activeOwnedPlanId &&
      userId &&
      !isKeySyncPending &&
      !isRetrySetupPending
    ) {
      const localVersion = keyVersionQuery.data;
      const serverHasKey = serverKeysQuery.data.some(
        (k) => k.keyVersion === localVersion,
      );

      if (!serverHasKey) {
        logger.warn(
          "E2EE: Local keyVersion=" +
            localVersion +
            " not found on server (server has " +
            serverKeysQuery.data.length +
            " keys). Re-syncing...",
        );
        keySyncMutate({
          dek: dekCryptoKey,
          planId: activeOwnedPlanId,
          userId,
        });
      }
    }
  }, [
    isReady,
    dekCryptoKey,
    keyVersionQuery.data,
    serverKeysQuery.isFetched,
    serverKeysQuery.data,
    activeOwnedPlanId,
    userId,
    isKeySyncPending,
    keySyncMutate,
    isRetrySetupPending,
  ]);

  // ── Device copy sync (the server holds this device's copy) ──────────
  //
  // Once per plan and session: if the server lists this device's key as
  // active but lacks this device's copy of the plan's DEK, upload it. Older
  // app versions removed those copies when they saved a recovery document.
  // Only ever this device's own copy (see wrapDEKForThisDevice).

  const deviceCopySyncedPlans = useRef(new Set<string>());

  useEffect(() => {
    if (
      !isReady ||
      !dekCryptoKey ||
      !activeOwnedPlanId ||
      !userId ||
      keyVersionQuery.data == null ||
      !serverKeysQuery.data
    ) {
      return;
    }
    const localVersion = keyVersionQuery.data;
    const serverListsKeyAsActive = serverKeysQuery.data.some(
      (key) => key.keyVersion === localVersion && key.isActive,
    );
    if (!serverListsKeyAsActive) return;

    const syncKey = `${userId}:${activeOwnedPlanId}`;
    if (deviceCopySyncedPlans.current.has(syncKey)) return;
    deviceCopySyncedPlans.current.add(syncKey);

    const synced = deviceCopySyncedPlans.current;
    deviceCopySyncMutate(
      { dek: dekCryptoKey, planId: activeOwnedPlanId, userId },
      // Try again the next time the plan is opened.
      { onError: () => synced.delete(syncKey) },
    );
  }, [
    isReady,
    dekCryptoKey,
    activeOwnedPlanId,
    userId,
    keyVersionQuery.data,
    serverKeysQuery.data,
    deviceCopySyncMutate,
  ]);

  // ── Background security: clear DEK from memory ──────────────────────

  useEffect(() => {
    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (!userId) return;

      if (nextState === "background" || nextState === "inactive") {
        // Remove plan DEK + shared DEK queries so they re-fetch on foreground
        queryClient.removeQueries({
          queryKey: queryKeys.crypto.planDeks(userId),
        });
        queryClient.removeQueries({
          predicate: (query) =>
            query.queryKey[0] === "crypto" && query.queryKey[1] === "sharedDEK",
        });
      }
      // On "active", useOwnedPlanDEKQuery automatically re-executes since the query
      // was removed (treated as fresh mount)
    };

    const subscription = AppState.addEventListener(
      "change",
      handleAppStateChange,
    );
    return () => subscription.remove();
  }, [userId, queryClient]);

  // ── Sign-out cleanup ─────────────────────────────────────────────────

  useEffect(() => {
    if (!isSignedIn) {
      queryClient.removeQueries({ queryKey: queryKeys.crypto.all() });
    }
  }, [isSignedIn, queryClient]);

  // ── Convenience methods ──────────────────────────────────────────────
  // These use `activeDEK` so they work correctly whether viewing the
  // user's own plan or a shared (trusted contact) plan.

  const encrypt = useCallback(
    async (plaintext: string): Promise<EncryptedPayload> => {
      if (!activeDEK) throw new Error("Encryption keys not ready");
      return encryptString(plaintext, activeDEK);
    },
    [activeDEK],
  );

  const decrypt = useCallback(
    async (payload: EncryptedPayload): Promise<string> => {
      if (!activeDEK) throw new Error("Encryption keys not ready");
      return decryptString(payload, activeDEK);
    },
    [activeDEK],
  );

  const encryptFile = useCallback(
    async (data: ArrayBuffer): Promise<ArrayBuffer> => {
      if (!activeDEK) throw new Error("Encryption keys not ready");
      return encryptFileForUpload(data, activeDEK);
    },
    [activeDEK],
  );

  const decryptFile = useCallback(
    async (data: ArrayBuffer): Promise<ArrayBuffer> => {
      if (!activeDEK) throw new Error("Encryption keys not ready");
      return decryptDownloadedFile(data, activeDEK);
    },
    [activeDEK],
  );

  // Imperative getSharedPlanDEK — fetches/reads the query cache, or triggers fetch
  const getSharedPlanDEK = useCallback(
    async (
      sharedPlanId: string,
      ownerId: string,
    ): Promise<CryptoKey | null> => {
      if (!userId) return null;
      try {
        return await queryClient.fetchQuery({
          queryKey: queryKeys.crypto.sharedDEK(sharedPlanId, ownerId),
          queryFn: async () => {
            const dekRecords = await keys.getMyDeks(sharedPlanId, ownerId);
            if (!dekRecords || dekRecords.length === 0) return null;

            const myKeyVersion = await getKeyVersion(userId);
            if (!myKeyVersion) return null; // No local keyVersion = can't unwrap
            const matchingDek = dekRecords.find(
              (d) => d.keyVersion === myKeyVersion,
            );
            if (!matchingDek) return null;

            const privateKey = await getPrivateKey(userId);
            if (!privateKey) return null;

            return unwrapDEK(matchingDek.encryptedDek, privateKey);
          },
          staleTime: Infinity,
        });
      } catch (error) {
        logger.error("E2EE: Failed to get shared plan DEK", error);
        return null;
      }
    },
    [userId, keys, queryClient],
  );

  const clearSharedDEKCache = useCallback(
    (planIdToClear: string) => {
      queryClient.removeQueries({
        predicate: (query) =>
          query.queryKey[0] === "crypto" &&
          query.queryKey[1] === "sharedDEK" &&
          query.queryKey[2] === planIdToClear,
      });
      logger.info("E2EE: Cleared shared DEK cache for plan " + planIdToClear);
    },
    [queryClient],
  );

  // ── Recovery methods (thin wrappers around mutations) ────────────────

  const recoverFromEscrow =
    useCallback(async (): Promise<EscrowRecoveryResult | null> => {
      if (ownedPlanIds.length === 0 || !userId) {
        logger.error("E2EE: Cannot recover without an owned plan and userId");
        return null;
      }
      try {
        const restoredPlanIds = await escrowRecoveryMutateAsync({
          planIds: ownedPlanIds,
          userId,
        });
        return { restoredPlanIds };
      } catch (error) {
        logger.warn("E2EE: Escrow recovery failed", { error });
        return null;
      }
    }, [escrowRecoveryMutateAsync, ownedPlanIds, userId]);

  const completeRecovery = useCallback(async () => {
    if (!userId) return;
    // Refetch key queries and wait for them to resolve before returning.
    // The recovery flows already invalidated these, but the refetches may
    // still be in-flight. Using refetchQueries ensures we block until the
    // plan's DEK is loaded, preventing the app layout's needsRecovery guard
    // from redirecting back to the recovery screen.
    await queryClient.refetchQueries({
      queryKey: queryKeys.crypto.hasKeys(userId),
    });
    await queryClient.refetchQueries({
      queryKey: queryKeys.crypto.planDeks(userId),
    });
    await queryClient.refetchQueries({
      queryKey: queryKeys.crypto.keyVersion(userId),
    });
    // Plans this device couldn't unlock before may be unlocked now.
    queryClient.invalidateQueries({
      queryKey: queryKeys.crypto.planKeysOnDevice(userId),
    });
    logger.info("E2EE: Recovery complete, key queries settled");
  }, [userId, queryClient]);

  // ── Context value ────────────────────────────────────────────────────

  const value = useMemo<CryptoContextType>(
    () => ({
      isReady,
      isLoading,
      dekCryptoKey,
      activeDEK,
      isActiveDEKLoading,
      isActivePlanReady,
      sharedPlanDEKUnavailable,
      needsRecovery,
      encrypt,
      decrypt,
      encryptFile,
      decryptFile,
      backupStatus,
      backupStatusLoaded,
      backupStatusState,
      getSharedPlanDEK,
      recoverFromEscrow,
      clearSharedDEKCache,
      completeRecovery,
    }),
    [
      isReady,
      isLoading,
      dekCryptoKey,
      activeDEK,
      isActiveDEKLoading,
      isActivePlanReady,
      sharedPlanDEKUnavailable,
      needsRecovery,
      encrypt,
      decrypt,
      encryptFile,
      decryptFile,
      backupStatus,
      backupStatusLoaded,
      backupStatusState,
      getSharedPlanDEK,
      recoverFromEscrow,
      clearSharedDEKCache,
      completeRecovery,
    ],
  );

  return (
    <CryptoContext.Provider value={value}>{children}</CryptoContext.Provider>
  );
}

/**
 * Hook to access the crypto context.
 * Must be used within a CryptoProvider.
 */
export function useCrypto(): CryptoContextType {
  const context = useContext(CryptoContext);
  if (!context) {
    throw new Error("useCrypto must be used within a CryptoProvider");
  }
  return context;
}

/**
 * Hook to get the DEK CryptoKey if available.
 * Returns null if keys aren't ready (for optional encryption paths).
 */
export function useOptionalCrypto(): CryptoContextType | null {
  return useContext(CryptoContext);
}
