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
import { useCallback } from "react";

import { useApi } from "@/api";
import { base64ToUint8, uint8ToBase64 } from "@/lib/crypto/aes";
import {
  removeDeletedPlansRecoveryCopies,
  syncDeletedPlansToRecoveryDocument,
} from "@/lib/crypto/deletedPlanKeys";
import { exportDEK, getKeyVersion } from "@/lib/crypto/keys";
import {
  type BackupPlansInput,
  coverPlans,
  setPlanEscrow,
  type SetPlanEscrowInput,
  type SetPlanEscrowResult,
} from "@/lib/crypto/planEscrow";
import { resolveOwnedPlanDEKs } from "@/lib/crypto/planKeys";
import {
  type KeyBackupStatus,
  RECOVERY_DOCUMENT_PBKDF2_ITERATIONS,
  RECOVERY_DOCUMENT_PBKDF2_SALT,
} from "@/lib/crypto/types";
import { applyEscrowChange, clearPlanEscrowFailures } from "@/lib/escrowPlans";
import { logger } from "@/lib/logger";
import { mutationKeys, queryKeys } from "@/lib/queryKeys";
import {
  clearUnsavedDocument,
  noteUnsavedCopies,
  noteUnsavedDocument,
} from "@/lib/unsavedRecoveryDocument";
import { entropyToMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import QuickCrypto from "react-native-quick-crypto";

// The plain functions live in lib/crypto/planEscrow.ts; these types are
// re-exported for the screens that read a mutation's input or result.
export type { BackupCoverage, BackupPlansInput } from "@/lib/crypto/planEscrow";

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
 * The plans the user deleted and can still restore follow the new document
 * too (see lib/crypto/deletedPlanKeys.ts), so a restored plan never comes
 * back covered by a document the user no longer has. They are not part of
 * the coverage returned; `deletedPlansNotUpdated` counts the ones whose
 * copy couldn't be changed.
 *
 * Returns the 12 words so the screen can display them and generate a PDF,
 * with the plans the document covers.
 */
export function useGenerateRecoveryDocumentMutation() {
  const queryClient = useQueryClient();
  const { keys, plans, entries, wishes, messages } = useApi();

  return useMutation({
    mutationFn: async ({ planIds, oldestPlanId, userId }: BackupPlansInput) => {
      // 0. Read the deleted plans before anything is made. If the read
      //    fails, the old document is untouched and the person tries again;
      //    going on without the list would leave the old document opening
      //    a deleted plan once it is restored.
      const deletedPlanIds = (await plans.listDeleted()).map((plan) => plan.id);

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

      /**
       * Encrypt a plan's DEK with the document's wrapping key.
       * @returns the blob stored as the plan's recovery copy
       */
      const wrapForDocument = async (dek: CryptoKey): Promise<string> => {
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

        return JSON.stringify({
          v: 1,
          iv: uint8ToBase64(iv),
          data: uint8ToBase64(new Uint8Array(encryptedDEK)),
          salt: uint8ToBase64(salt),
          kdf: "pbkdf2",
          iterations: RECOVERY_DOCUMENT_PBKDF2_ITERATIONS,
        });
      };

      // Nobody has the words yet, so note that before the server can have them
      noteUnsavedDocument(planIds, await keys.listDeks());

      // 5. Per plan: encrypt its DEK with the wrapping key and store the
      //    blob on the server (atomic create/replace)
      const coverage = await coverPlans(
        planIds,
        async (planId) => {
          const dek = deks.get(planId);
          if (!dek) return false;

          const stored = await keys.rotateDek({
            planId,
            newDeks: [
              {
                recipientId: userId,
                dekType: "recovery",
                encryptedDek: await wrapForDocument(dek),
                keyVersion: currentKeyVersion,
              },
            ],
          });
          noteUnsavedCopies(planId, stored);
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

      // 7. The plans the user deleted and can still restore: the same two
      //    steps, with the keys this device holds. A plan that fails
      //    doesn't undo the document; the screen says how many did.
      const deletedPlans = await syncDeletedPlansToRecoveryDocument({
        userId,
        deletedPlanIds,
        keyVersion: currentKeyVersion,
        wrapForDocument,
        keys,
      });

      return {
        words,
        ...coverage,
        /** Deleted plans whose recovery copy may still be the old document's */
        deletedPlansNotUpdated: deletedPlans.failedPlanIds.length,
      };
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
 * longer work. That includes the plans the user deleted and can still
 * restore, so a restored plan doesn't bring the document back.
 */
export function useDisableRecoveryDocumentMutation() {
  const queryClient = useQueryClient();
  const { keys, plans } = useApi();

  return useMutation({
    mutationFn: async ({ planIds }: { planIds: string[] }) => {
      // Not best-effort: if one plan's copy can't be deleted, the document
      // still opens that plan, and the user must know to try again.
      //
      // The deleted plans go first. The screen offers "disable" for as long
      // as a live plan holds a copy, so a failure anywhere below leaves the
      // person a way to try again. The other way around, a failure on a
      // deleted plan would come after the document already reads as off.
      const deletedPlans = await plans.listDeleted();
      await removeDeletedPlansRecoveryCopies(
        deletedPlans.map((plan) => plan.id),
        keys,
      );
      for (const planId of planIds) {
        await keys.deleteDek(planId, "recovery");
      }
      clearUnsavedDocument(planIds);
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

/**
 * Count the new recovery document as set up, once the person says they have
 * it or its words.
 */
export function useConfirmRecoveryDocument() {
  const queryClient = useQueryClient();

  return useCallback(
    (planIds: string[]) => {
      clearUnsavedDocument(planIds);
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.backupStatusAll(),
      });
    },
    [queryClient],
  );
}

// ============================================================================
// Escrow mutations
// ============================================================================

/** What a plan's switch passes when it is flipped. */
export type SetPlanEscrowChange = Omit<SetPlanEscrowInput, "planId">;

/**
 * Turn Legacy Made recovery (KMS escrow) on or off for one plan (see
 * setPlanEscrow for what each direction does).
 *
 * - Each change is confirmed by the server before anything is shown. The
 *   cached backup status is then updated in place, so the switch doesn't
 *   wait on (or depend on) the refresh that follows.
 * - The mutation key holds the plan id, so a change is found in the
 *   mutation cache by plan. A plan's row reads its progress and failure
 *   from there (see usePlanEscrowSwitch) and not from this hook's own
 *   `isPending` / `error`, which only the component that started the change
 *   would see: a change paused while offline outlives that component.
 * - A change that ends without failing clears the plan's earlier failures
 *   from that cache, so an old failure can't be reported again later.
 *
 * @param planId a plan the user owns
 */
export function useSetPlanEscrowMutation(planId: string) {
  const queryClient = useQueryClient();
  const { keys, entries, wishes, messages } = useApi();

  return useMutation({
    mutationKey: mutationKeys.crypto.planEscrow(planId),
    mutationFn: (change: SetPlanEscrowChange): Promise<SetPlanEscrowResult> =>
      setPlanEscrow({ planId, ...change }, keys, {
        entries,
        wishes,
        messages,
      }),
    onSuccess: (result, { turnOn, userId }) => {
      // An earlier failure for the plan is over: this change got an answer.
      clearPlanEscrowFailures(queryClient.getMutationCache(), planId);

      if (result === "key_not_on_device") {
        // Every row for the plan now knows its key isn't here, without
        // waiting for the key check to run again.
        queryClient.setQueryData<boolean>(
          queryKeys.crypto.planKeyOnDevice(userId, planId),
          false,
        );
        return;
      }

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
    onError: (error, { turnOn }) => {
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
