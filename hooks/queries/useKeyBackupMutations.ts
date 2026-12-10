/**
 * Key Backup Mutations
 *
 * TanStack Query mutations for key backup management (escrow + recovery document).
 * Follows the crypto mutation pattern: no optimistic updates, onSuccess invalidation.
 *
 * A backup covers every plan the user owns: each plan has its own key, so
 * each mutation here works through the list of owned plans.
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useApi } from "@/api";
import { ApiClientError } from "@/api/errors";
import type { KeysService } from "@/api/keys";
import { base64ToUint8, uint8ToBase64 } from "@/lib/crypto/aes";
import { exportDEK, getKeyVersion } from "@/lib/crypto/keys";
import {
  type PlanContentApi,
  resolveOwnedPlanDEKs,
} from "@/lib/crypto/planKeys";
import {
  type KeyBackupStatus,
  RECOVERY_DOCUMENT_PBKDF2_ITERATIONS,
  RECOVERY_DOCUMENT_PBKDF2_SALT,
} from "@/lib/crypto/types";
import { applyEscrowChange } from "@/lib/escrowPlans";
import { logger } from "@/lib/logger";
import { queryKeys } from "@/lib/queryKeys";
import { entropyToMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import QuickCrypto from "react-native-quick-crypto";

/** The owned plans a backup mutation works on. */
export interface BackupPlansInput {
  /** Ids of the plans the user owns */
  planIds: string[];
  /** Id of the oldest of them (the plan a pre-multi-plan key belongs to) */
  oldestPlanId: string | null;
  userId: string;
}

/** Which plans a backup mutation reached. */
export interface BackupCoverage {
  /** Plans the backup now covers */
  coveredPlanIds: string[];
  /** Plans it couldn't cover (not unlocked on this device, or the save failed) */
  uncoveredPlanIds: string[];
  /**
   * The uncovered plans whose save failed. Their key is on this device, so
   * trying again can work; the rest need to be unlocked here first.
   */
  failedPlanIds: string[];
}

/**
 * None of the plans a backup was asked to cover has its key on this device,
 * and nothing else went wrong. The way forward is to get the plan onto this
 * device (open it and restore it), not to try again.
 */
export class NoPlanKeyOnDeviceError extends Error {
  constructor() {
    super("No encryption key found");
    this.name = "NoPlanKeyOnDeviceError";
  }
}

/**
 * Run one step per plan and sort the plans by whether it worked.
 *
 * @param planIds every plan the backup should cover
 * @param run the step; return false (or throw) when the plan wasn't covered
 * @param failureMessage logged with the error when a step throws
 * @throws when no plan was covered at all: the last error a step threw, or
 *   NoPlanKeyOnDeviceError when no step threw
 */
async function coverPlans(
  planIds: string[],
  run: (planId: string) => Promise<boolean>,
  failureMessage: string,
): Promise<BackupCoverage> {
  const coveredPlanIds: string[] = [];
  const uncoveredPlanIds: string[] = [];
  const failedPlanIds: string[] = [];
  let lastError: unknown = null;

  for (const planId of planIds) {
    try {
      const covered = await run(planId);
      (covered ? coveredPlanIds : uncoveredPlanIds).push(planId);
    } catch (error) {
      logger.error(failureMessage, error, { planId });
      lastError = error;
      uncoveredPlanIds.push(planId);
      failedPlanIds.push(planId);
    }
  }

  if (coveredPlanIds.length === 0) {
    throw lastError ?? new NoPlanKeyOnDeviceError();
  }
  return { coveredPlanIds, uncoveredPlanIds, failedPlanIds };
}

// ============================================================================
// Recovery document mutations
// ============================================================================

/**
 * Generate (or replace) a recovery document.
 *
 * Generates a 12-word BIP-39 mnemonic, derives a wrapping key from entropy,
 * and encrypts each owned plan's DEK with it. Each encrypted blob is stored
 * on the server via rotateDek (atomic replace of that plan's existing
 * recovery DEK), so one document opens every plan it covers.
 *
 * The words are not kept anywhere, so a plan added later is not covered
 * until the user makes a new document.
 *
 * Returns the 12 words so the screen can display them and generate a PDF,
 * with the plans the document covers.
 */
export function useGenerateRecoveryDocumentMutation() {
  const queryClient = useQueryClient();
  const { keys, entries, wishes, messages } = useApi();

  return useMutation({
    mutationFn: async ({ planIds, oldestPlanId, userId }: BackupPlansInput) => {
      // 1. Generate 16 bytes of random entropy (128 bits → 12 words)
      const entropy = QuickCrypto.getRandomValues(
        new Uint8Array(16),
      ) as Uint8Array;

      // 2. Convert to 12-word mnemonic
      const mnemonic = entropyToMnemonic(entropy, wordlist);
      const words = mnemonic.split(" ");

      // 3. Derive wrapping key from entropy via PBKDF2
      const salt = new TextEncoder().encode(RECOVERY_DOCUMENT_PBKDF2_SALT);
      const derivedKey = QuickCrypto.pbkdf2Sync(
        entropy,
        salt,
        RECOVERY_DOCUMENT_PBKDF2_ITERATIONS,
        32,
        "sha256",
      );

      const wrappingKey = await QuickCrypto.subtle.importKey(
        "raw",
        derivedKey,
        { name: "AES-GCM" },
        false,
        ["encrypt"],
      );

      const currentKeyVersion = await getKeyVersion(userId);
      if (!currentKeyVersion) throw new Error("No key version found");

      // 4. Get each owned plan's DEK
      const deks = await resolveOwnedPlanDEKs({
        userId,
        planIds,
        oldestPlanId,
        keys,
        content: { entries, wishes, messages },
      });

      // 5. Per plan: encrypt its DEK with the wrapping key and store the
      //    blob on the server (atomic create/replace)
      const coverage = await coverPlans(
        planIds,
        async (planId) => {
          const dek = deks.get(planId);
          if (!dek) return false;

          const dekBytes = base64ToUint8(await exportDEK(dek));
          const iv = QuickCrypto.getRandomValues(
            new Uint8Array(12),
          ) as Uint8Array;
          const encryptedDEK = await QuickCrypto.subtle.encrypt(
            { name: "AES-GCM", iv },
            wrappingKey,
            dekBytes,
          );
          // Zero the raw DEK bytes after encryption
          dekBytes.fill(0);

          const blob = JSON.stringify({
            v: 1,
            iv: uint8ToBase64(iv),
            data: uint8ToBase64(new Uint8Array(encryptedDEK)),
            salt: uint8ToBase64(salt),
            kdf: "pbkdf2",
            iterations: RECOVERY_DOCUMENT_PBKDF2_ITERATIONS,
          });

          await keys.rotateDek({
            planId,
            newDeks: [
              {
                recipientId: userId,
                dekType: "recovery",
                encryptedDek: blob,
                keyVersion: currentKeyVersion,
              },
            ],
          });
          return true;
        },
        "E2EE: Failed to save a plan's recovery document copy",
      );

      // 6. A plan the new document doesn't cover may still hold a copy made
      //    for an older document. Remove it, so the plan shows as not
      //    covered instead of covered by words the user no longer has.
      for (const planId of coverage.uncoveredPlanIds) {
        try {
          await keys.deleteDek(planId, "recovery");
        } catch (error) {
          logger.error(
            "E2EE: Failed to remove an outdated recovery document copy",
            error,
            { planId },
          );
        }
      }

      return { words, ...coverage };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.backupStatusAll(),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.recoveryEvents(),
      });
    },
    onError: (err) => {
      logger.error("E2EE: Failed to generate recovery document", err);
    },
  });
}

/**
 * Permanently disable an existing recovery document.
 * Deletes every plan's recovery DEK record so the old document's words no
 * longer work.
 */
export function useDisableRecoveryDocumentMutation() {
  const queryClient = useQueryClient();
  const { keys } = useApi();

  return useMutation({
    mutationFn: async ({ planIds }: { planIds: string[] }) => {
      // Not best-effort: if one plan's copy can't be deleted, the document
      // still opens that plan, and the user must know to try again.
      for (const planId of planIds) {
        await keys.deleteDek(planId, "recovery");
      }
    },
    // Some plans may have been cleared before a failure, so refresh either way.
    onSettled: () => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.backupStatusAll(),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.recoveryEvents(),
      });
    },
    onError: (err) => {
      logger.error("E2EE: Failed to disable recovery document", err);
    },
  });
}

// ============================================================================
// Escrow mutations
// ============================================================================

/**
 * Fetch the escrow RSA public key and import it for encrypting DEKs
 * (RSA-OAEP, SHA-256).
 */
async function fetchEscrowPublicKey(
  keysService: Pick<KeysService, "getEscrowPublicKey">,
) {
  // 1. Fetch the escrow RSA public key (SPKI/DER, base64)
  const { publicKey: publicKeyBase64 } = await keysService.getEscrowPublicKey();

  // 2. Import as RSA-OAEP public key
  return QuickCrypto.subtle.importKey(
    "spki",
    base64ToUint8(publicKeyBase64),
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["encrypt"],
  );
}

/**
 * Encrypt a DEK with the escrow RSA public key.
 * The server never sees the plaintext DEK during enrollment.
 * @returns base64 ciphertext
 */
async function encryptDekForEscrow(
  dek: CryptoKey,
  escrowPublicKey: Awaited<ReturnType<typeof fetchEscrowPublicKey>>,
): Promise<string> {
  const dekBytes = base64ToUint8(await exportDEK(dek));
  const ciphertext = await QuickCrypto.subtle.encrypt(
    { name: "RSA-OAEP" },
    escrowPublicKey,
    dekBytes,
  );
  // Zero the raw DEK bytes after encryption
  dekBytes.fill(0);

  return uint8ToBase64(new Uint8Array(ciphertext));
}

/**
 * Put the given plans' keys in KMS escrow.
 *
 * Each DEK is encrypted on this device with the escrow RSA public key, and
 * only the ciphertext is sent. The server never sees the plaintext.
 *
 * @param content reads a plan's data, so a key the server holds for this
 *   device can be checked before it is used (see resolveOwnedPlanDEK)
 * @throws when no plan could be covered (NoPlanKeyOnDeviceError when the
 *   only reason is that no key is on this device)
 */
export async function escrowPlanKeys(
  { planIds, oldestPlanId, userId }: BackupPlansInput,
  keys: Pick<
    KeysService,
    | "getEscrowPublicKey"
    | "enableEscrow"
    | "getMyDeks"
    | "getMyKeys"
    | "storeDek"
  >,
  content: PlanContentApi,
): Promise<BackupCoverage> {
  const [escrowPublicKey, deks] = await Promise.all([
    fetchEscrowPublicKey(keys),
    resolveOwnedPlanDEKs({ userId, planIds, oldestPlanId, keys, content }),
  ]);

  return coverPlans(
    planIds,
    async (planId) => {
      const dek = deks.get(planId);
      if (!dek) return false;
      const encryptedDek = await encryptDekForEscrow(dek, escrowPublicKey);
      await keys.enableEscrow({ planId, encryptedDek });
      return true;
    },
    "E2EE: Failed to put a plan's key in escrow",
  );
}

/**
 * Enable KMS escrow for the plans given.
 * Used by the one-plan layout of the Legacy Made recovery screen; a plan's
 * own switch uses useSetPlanEscrowMutation.
 */
export function useEnableEscrowMutation() {
  const queryClient = useQueryClient();
  const { keys, entries, wishes, messages } = useApi();

  return useMutation({
    mutationFn: (input: BackupPlansInput) =>
      escrowPlanKeys(input, keys, { entries, wishes, messages }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.backupStatusAll(),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.recoveryEvents(),
      });
    },
    onError: (err) => {
      logger.error("E2EE: Failed to enable escrow recovery", err);
    },
  });
}

/**
 * Revoke KMS escrow for the plans given.
 * Server deletes each plan's escrowed DEK.
 */
export function useRevokeEscrowMutation() {
  const queryClient = useQueryClient();
  const { keys } = useApi();

  return useMutation({
    mutationFn: async ({ planIds }: { planIds: string[] }) => {
      // Not best-effort: a plan left in escrow must surface as an error.
      for (const planId of planIds) {
        try {
          await keys.revokeEscrow(planId);
        } catch (error) {
          // 404: this plan has no escrow copy (e.g. added after escrow was
          // turned on), so there is nothing to revoke.
          const nothingToRevoke =
            error instanceof ApiClientError && error.statusCode === 404;
          if (!nothingToRevoke) throw error;
        }
      }
    },
    // Some plans may have been revoked before a failure, so refresh either way.
    onSettled: () => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.backupStatusAll(),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.recoveryEvents(),
      });
    },
    onError: (err) => {
      logger.error("E2EE: Failed to revoke escrow recovery", err);
    },
  });
}

/** One flip of a plan's Legacy Made recovery switch. */
export interface SetPlanEscrowInput {
  /** A plan the user owns */
  planId: string;
  /** True to turn recovery on for the plan, false to turn it off */
  turnOn: boolean;
  /** Id of the oldest plan the user owns (see resolveOwnedPlanDEK) */
  oldestPlanId: string | null;
  userId: string;
}

/**
 * How a flip of the switch ended:
 * - "changed": the server holds the new setting.
 * - "key_not_on_device": recovery couldn't be turned on because this device
 *   doesn't hold the plan's key. Nothing changed, and trying again won't
 *   help until the plan is on this device.
 */
export type SetPlanEscrowResult = "changed" | "key_not_on_device";

/**
 * Turn Legacy Made recovery (KMS escrow) on or off for one plan.
 *
 * - On: encrypts the plan's key for escrow on this device and stores it.
 * - Off: the server deletes the plan's escrow copy. Needs no key, and a
 *   plan that has no copy counts as already off.
 * - Each change is confirmed by the server before anything is shown. The
 *   cached backup status is then updated in place, so the switch doesn't
 *   wait on (or depend on) the refresh that follows.
 *
 * Use one instance per switch: `isPending`, `error` and `data` then belong
 * to that plan alone.
 */
export function useSetPlanEscrowMutation() {
  const queryClient = useQueryClient();
  const { keys, entries, wishes, messages } = useApi();

  return useMutation({
    mutationFn: async ({
      planId,
      turnOn,
      oldestPlanId,
      userId,
    }: SetPlanEscrowInput): Promise<SetPlanEscrowResult> => {
      if (turnOn) {
        try {
          await escrowPlanKeys(
            { planIds: [planId], oldestPlanId, userId },
            keys,
            { entries, wishes, messages },
          );
        } catch (error) {
          if (!(error instanceof NoPlanKeyOnDeviceError)) throw error;
          // Expected on a device the plan's key hasn't reached: a result,
          // not a failure, so it isn't retried or reported as a bug.
          logger.info("E2EE: Plan key isn't on this device; escrow not on", {
            planId,
          });
          return "key_not_on_device";
        }
        return "changed";
      }

      try {
        await keys.revokeEscrow(planId);
      } catch (error) {
        // 404: the plan has no escrow copy (turned off on another device),
        // so it is already off.
        const alreadyOff =
          error instanceof ApiClientError && error.statusCode === 404;
        if (!alreadyOff) throw error;
        logger.info("E2EE: Escrow recovery was already off for the plan", {
          planId,
        });
      }
      return "changed";
    },
    onSuccess: (result, { planId, turnOn }) => {
      if (result !== "changed") return;

      // 1. Show the confirmed change in every cached backup status.
      const changedAt = new Date().toISOString();
      queryClient.setQueriesData<KeyBackupStatus>(
        { queryKey: queryKeys.crypto.backupStatusAll() },
        (status) =>
          status && {
            ...status,
            escrow: applyEscrowChange(status.escrow, {
              planId,
              isOn: turnOn,
              at: changedAt,
            }),
          },
      );

      // 2. Read the server's version (exact dates, changes made elsewhere).
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.backupStatusAll(),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.recoveryEvents(),
      });
    },
    onError: (error, { planId, turnOn }) => {
      logger.error(
        turnOn
          ? "E2EE: Failed to enable escrow recovery for a plan"
          : "E2EE: Failed to revoke escrow recovery for a plan",
        error,
        { planId },
      );
      // The request may have reached the server before it failed here.
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.backupStatusAll(),
      });
    },
  });
}
