/**
 * useDocumentRecovery - Shared recovery logic for recovery document screens
 *
 * Encapsulates the mnemonic → DEK recovery flow so both QR scan
 * and manual word entry screens can reuse the same logic.
 *
 * One document opens every plan it was made for, so recovery works through
 * all the recovery copies the account has.
 */

import { useApi } from "@/api";
import { usePlan } from "@/data/PlanProvider";
import { base64ToUint8, uint8ToBase64 } from "@/lib/crypto/aes";
import { useCrypto } from "@/lib/crypto/CryptoProvider";
import { importDEK } from "@/lib/crypto/keys";
import {
  keepRecoveredPlanDEKs,
  prepareDeviceKeyForRecovery,
} from "@/lib/crypto/planKeys";
import {
  RECOVERY_DOCUMENT_PBKDF2_ITERATIONS,
  RECOVERY_DOCUMENT_PBKDF2_SALT,
} from "@/lib/crypto/types";
import { describePlanRestore } from "@/lib/escrowPlans";
import { logger } from "@/lib/logger";
import { useAuth } from "@clerk/expo";
import { mnemonicToEntropy, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { useCallback, useMemo, useRef, useState } from "react";
import QuickCrypto from "react-native-quick-crypto";

/** Shown when the person's plans couldn't be loaded, so nothing was tried. */
const PLANS_NOT_LOADED_MESSAGE =
  "We couldn’t load your plans just now. Please check your connection and try again.";

/** Shown when the plans loaded on this try, so the next one can recover. */
const PLANS_JUST_LOADED_MESSAGE = "Your plans are ready now. Please try again.";

/**
 * @returns
 * - `recoverFromMnemonic`: run the recovery with the 12 words
 * - `restoreSummary`: what the recovery did, plan by plan, once at least
 *   one plan is ready on this device (see describePlanRestore); null before
 */
export function useDocumentRecovery() {
  const { keys, entries, wishes, messages } = useApi();
  const {
    ownedPlans,
    oldestOwnedPlanId,
    hasLoadedOwnedPlans,
    refetch: refetchPlans,
  } = usePlan();
  const { userId } = useAuth();
  const { completeRecovery } = useCrypto();

  const ownedPlanIds = useMemo(
    () => ownedPlans.map((plan) => plan.id),
    [ownedPlans],
  );

  const [isRecovering, setIsRecovering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What the recovery did; null until it has run
  const [outcome, setOutcome] = useState<{
    restoredPlanIds: string[];
    keptOwnKeyPlanIds: string[];
  } | null>(null);

  // True while a recovery runs. A ref, because the scanner can report the
  // same code twice before `isRecovering` reaches the next render, and two
  // recoveries at once could each register a device key.
  const isRunningRef = useRef(false);

  const recoverFromMnemonic = useCallback(
    async (mnemonicString: string) => {
      if (isRunningRef.current) return;
      if (!userId) {
        setError("You’ve been signed out. Please sign in and try again.");
        return;
      }

      isRunningRef.current = true;
      setIsRecovering(true);
      setError(null);

      try {
        // 0. Without the plan list there is nothing to match the document
        //    to. Read it again, so the next try can work. (This call can't
        //    go on by itself: it still holds the empty list.)
        if (!hasLoadedOwnedPlans) {
          const plansLoaded = await refetchPlans();
          throw new Error(
            plansLoaded ? PLANS_JUST_LOADED_MESSAGE : PLANS_NOT_LOADED_MESSAGE,
          );
        }
        if (ownedPlanIds.length === 0) {
          throw new Error(
            "This account doesn’t have a plan to restore with a recovery document.",
          );
        }

        // 1. Validate mnemonic
        if (!validateMnemonic(mnemonicString, wordlist)) {
          throw new Error(
            "Invalid recovery words. Please check that all 12 words are correct.",
          );
        }

        // 2. Get entropy from mnemonic
        const entropy = mnemonicToEntropy(mnemonicString, wordlist);

        // 3. Derive wrapping key from entropy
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
          ["decrypt"],
        );

        // 4. Fetch the recovery document copies of the user's plan keys
        const dekRecords = await keys.listDeks();
        const recoveryCopies = dekRecords.filter(
          (record) =>
            record.dekType === "recovery" &&
            ownedPlanIds.includes(record.planId),
        );
        if (recoveryCopies.length === 0) {
          throw new Error(
            "We couldn’t find a matching backup for this recovery document. It may be from a different account, or the backup may no longer be available.",
          );
        }

        // 5. Decrypt each copy. A copy made for a different (older) document
        //    doesn't open with these words and is skipped.
        const recoveredDEKs: { planId: string; dek: CryptoKey }[] = [];
        for (const copy of recoveryCopies) {
          try {
            const blob = JSON.parse(copy.encryptedDek) as {
              v: number;
              iv: string;
              data: string;
            };
            const decryptedDEKBytes = await QuickCrypto.subtle.decrypt(
              { name: "AES-GCM", iv: base64ToUint8(blob.iv) },
              wrappingKey,
              base64ToUint8(blob.data),
            );
            const dek = await importDEK(
              uint8ToBase64(new Uint8Array(decryptedDEKBytes)),
            );
            recoveredDEKs.push({ planId: copy.planId, dek });
          } catch (decryptError) {
            logger.info(
              "E2EE: A recovery document copy didn't open with these words",
              { planId: copy.planId, error: String(decryptError) },
            );
          }
        }
        if (recoveredDEKs.length === 0) {
          throw new Error(
            "These words don’t seem to match. Please double-check that you’ve entered them exactly as they appear on your recovery document.",
          );
        }

        // 6. This device's key pair: the one it has if the server still
        //    knows it, otherwise a fresh one registered in the next step
        const device = await prepareDeviceKeyForRecovery(userId, keys);

        // 7. Keep each recovered DEK on this device and store its copy
        //    wrapped for this device's key. One plan failing doesn't stop
        //    the others.
        const kept = await keepRecoveredPlanDEKs(recoveredDEKs, {
          userId,
          oldestPlanId: oldestOwnedPlanId,
          device,
          keys,
          content: { entries, wishes, messages },
        });

        // 8. Complete recovery
        await completeRecovery();
        setOutcome({
          restoredPlanIds: kept.adoptedPlanIds,
          keptOwnKeyPlanIds: kept.keptOwnKeyPlanIds,
        });
        logger.info("E2EE: Keys recovered from recovery document", {
          adopted: kept.adoptedPlanIds.length,
          keptOwnKey: kept.keptOwnKeyPlanIds.length,
          failed: kept.failedPlanIds.length,
          ownedPlans: ownedPlanIds.length,
        });
      } catch (err) {
        logger.error("E2EE: Recovery from recovery document failed", err);
        setError(err instanceof Error ? err.message : "Recovery failed");
      } finally {
        isRunningRef.current = false;
        setIsRecovering(false);
      }
    },
    [
      ownedPlanIds,
      oldestOwnedPlanId,
      hasLoadedOwnedPlans,
      refetchPlans,
      userId,
      keys,
      entries,
      wishes,
      messages,
      completeRecovery,
    ],
  );

  // What the recovery did, plan by plan: a document that opened one plan
  // must not read as "everything is restored".
  const restoreSummary = useMemo(
    () =>
      outcome
        ? describePlanRestore(
            ownedPlans,
            outcome.restoredPlanIds,
            outcome.keptOwnKeyPlanIds,
            "document",
          )
        : null,
    [ownedPlans, outcome],
  );

  return {
    recoverFromMnemonic,
    isRecovering,
    error,
    setError,
    restoreSummary,
  };
}
