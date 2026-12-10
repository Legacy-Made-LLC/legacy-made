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
  adoptRecoveredPlanDEK,
  prepareDeviceKeyForRecovery,
} from "@/lib/crypto/planKeys";
import {
  RECOVERY_DOCUMENT_PBKDF2_ITERATIONS,
  RECOVERY_DOCUMENT_PBKDF2_SALT,
} from "@/lib/crypto/types";
import { logger } from "@/lib/logger";
import { useAuth } from "@clerk/expo";
import { mnemonicToEntropy, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { useCallback, useMemo, useState } from "react";
import QuickCrypto from "react-native-quick-crypto";

export function useDocumentRecovery() {
  const { keys, entries, wishes, messages } = useApi();
  const { ownedPlans } = usePlan();
  const { userId } = useAuth();
  const { completeRecovery } = useCrypto();

  const ownedPlanIds = useMemo(
    () => ownedPlans.map((plan) => plan.id),
    [ownedPlans],
  );

  const [isRecovering, setIsRecovering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isComplete, setIsComplete] = useState(false);

  const recoverFromMnemonic = useCallback(
    async (mnemonicString: string) => {
      if (ownedPlanIds.length === 0 || !userId) return;

      setIsRecovering(true);
      setError(null);

      try {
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
        //    knows it, otherwise a fresh one registered now
        const { register } = await prepareDeviceKeyForRecovery(userId, keys);
        const deviceKey = await register();

        // 7. Keep each recovered DEK on this device and store its copy
        //    wrapped for this device's key
        for (const { planId, dek } of recoveredDEKs) {
          await adoptRecoveredPlanDEK(dek, {
            userId,
            planId,
            deviceKey,
            keys,
            content: { entries, wishes, messages },
          });
        }

        // 8. Complete recovery
        await completeRecovery();
        setIsComplete(true);
        logger.info("E2EE: Keys recovered from recovery document", {
          recoveredPlans: recoveredDEKs.length,
          ownedPlans: ownedPlanIds.length,
        });
      } catch (err) {
        logger.error("E2EE: Recovery from recovery document failed", err);
        setError(err instanceof Error ? err.message : "Recovery failed");
      } finally {
        setIsRecovering(false);
      }
    },
    [ownedPlanIds, userId, keys, entries, wishes, messages, completeRecovery],
  );

  return { recoverFromMnemonic, isRecovering, error, setError, isComplete };
}
