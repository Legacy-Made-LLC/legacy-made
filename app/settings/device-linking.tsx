/**
 * Device Linking - Zero-Plaintext Key Transfer
 *
 * Links a new device without transferring plaintext keys.
 * - A device has one RSA key pair. Each plan the user owns has its own DEK.
 * - The new device registers its public key; the source device wraps every
 *   owned plan's DEK it can unlock with that key and stores the copies.
 *
 * Flow:
 * Device B (new): key pair (reused if it has a working one) → register →
 *   create session → deposit identity → show code → wait → fetch its copies
 * Device A (source): enter code → claim → fetch B's public key → wrap each
 *   owned plan's DEK → store
 *
 * Both sides work with whatever the other can give:
 * - A links the plans it can unlock and says which it couldn't include.
 * - B settles for the plans it received when no more arrive (an older app
 *   version on A sends one plan only) and says which are still locked.
 *
 * A device whose key the server deactivated, but which still holds the DEK
 * of every plan the account owns (or the account owns none), has nothing to
 * receive. Receive mode then registers a new key for it and uploads its own
 * copies, with no second device taking part.
 */

import { useApi } from "@/api";
import type { DekRecord } from "@/api/keys";
import { colors, spacing, typography } from "@/constants/theme";
import { usePlan } from "@/data/PlanProvider";
import { useSharedPlansQuery } from "@/hooks/queries/useSharedPlansQuery";
import { useShowTab } from "@/hooks/usePlanSwitching";
import { useCrypto } from "@/lib/crypto/CryptoProvider";
import {
  getKeyVersion,
  getPrivateKey,
  importPublicKey,
  storePlanDEK,
  unwrapDEK,
  wrapDEK,
} from "@/lib/crypto/keys";
import {
  listDeletedPlanIds,
  shareDeletedPlanKeysWithDevice,
} from "@/lib/crypto/deletedPlanKeys";
import {
  isDEKRuledOutByPlanData,
  prepareDeviceKeyForRecovery,
  resolveOwnedPlanDEKs,
  uploadOwnDeviceCopy,
} from "@/lib/crypto/planKeys";
import { takeLinkReceiveStart } from "@/lib/linkReceiveStart";
import { logger } from "@/lib/logger";
import {
  formatNameList,
  getOwnedPlanName,
  getOwnedPlanNames,
} from "@/lib/planDisplay";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@clerk/expo";
import { Ionicons } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import QRCode from "qrcode";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SvgXml } from "react-native-svg";

type Mode = "send" | "receive";

/** How often the new device checks for its plan key copies. */
const POLL_INTERVAL_MS = 3000;

/**
 * Poll cycles the new device keeps waiting after the last new copy arrived,
 * before settling for the plans it has received. An older app version on the
 * source device sends one plan's key and nothing more.
 */
const QUIET_POLLS_BEFORE_SETTLING = 2;

/** What happened to the user's plans when a link finished. */
interface LinkOutcome {
  /** Source device: owned plans it couldn't include (not unlocked on it) */
  notIncludedPlanIds: string[];
  /** Source device: owned plans whose copy couldn't be saved */
  failedPlanIds: string[];
  /** New device: owned plans it still can't unlock */
  stillLockedPlanIds: string[];
  /**
   * New device: owned plans whose key arrived but couldn't be checked
   * against the plan's data just now. The key is checked, and kept, when
   * the plan is next opened.
   */
  uncheckedPlanIds: string[];
  /** New device: the plan opened because the one in use is still locked */
  openedPlanId: string | null;
}

const NOTHING_LEFT_OUT: LinkOutcome = {
  notIncludedPlanIds: [],
  failedPlanIds: [],
  stillLockedPlanIds: [],
  uncheckedPlanIds: [],
  openedPlanId: null,
};

/**
 * Linking moves the keys of plans the account owns. An account that owns no
 * plan has none to move; a plan shared with it opens on another device once
 * its owner shares the key again.
 */
/** Shown when linking is started before the account's plans have loaded. */
const PLANS_NOT_LOADED_MESSAGE =
  "Your plans haven\u2019t loaded yet. Please check your connection and try again.";

const NO_OWNED_PLAN_MESSAGE =
  "Linking a device moves the encryption keys for plans you own, and this account doesn\u2019t own one yet.";

export default function DeviceLinkingScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string }>();
  const { keys, plans, entries, wishes, messages } = useApi();
  const content = useMemo(
    () => ({ entries, wishes, messages }),
    [entries, wishes, messages],
  );
  const queryClient = useQueryClient();
  const {
    ownedPlans,
    hasLoadedOwnedPlans,
    isLoading: isPlanListLoading,
    refetch: refetchPlans,
    activeOwnedPlanId,
    oldestOwnedPlanId,
    switchToOwnedPlan,
  } = usePlan();
  const { data: sharedPlans } = useSharedPlansQuery();
  const { userId } = useAuth();
  const { completeRecovery } = useCrypto();
  const showTab = useShowTab();

  const ownedPlanIds = useMemo(
    () => ownedPlans.map((plan) => plan.id),
    [ownedPlans],
  );

  // If navigated with ?mode=receive (from recovery prompt), show receive UI.
  // Otherwise go straight to send — this screen is only reachable from the menu
  // when the device already has encryption keys, so "receive" doesn't apply.
  const mode: Mode = params.mode === "receive" ? "receive" : "send";
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionCode, setSessionCode] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [isComplete, setIsComplete] = useState(false);
  const [outcome, setOutcome] = useState<LinkOutcome>(NOTHING_LEFT_OUT);
  const [codeInput, setCodeInput] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [scanned, setScanned] = useState(false);
  const [showManualInput, setShowManualInput] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();

  const codeInputRef = useRef("");
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Cleanup polling on unmount
  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  // Countdown timer for session code
  useEffect(() => {
    if (!expiresAt) return;

    const updateTimer = () => {
      const remaining = Math.max(
        0,
        Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000),
      );
      setSecondsLeft(remaining);
      if (remaining <= 0 && timerRef.current) {
        clearInterval(timerRef.current);
        setSessionCode(null);
        setQrSvg(null);
        if (pollRef.current) clearInterval(pollRef.current);
        setError("Session expired. Please generate a new one.");
      }
    };

    updateTimer();
    timerRef.current = setInterval(updateTimer, 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [expiresAt]);

  /**
   * RECEIVE MODE (Device B — new device):
   * 1. Find the owned plans this device can't unlock yet
   * 2. Get this device's key pair ready and registered (reusing a working one)
   * 3. Note the copies the server already holds for that key
   * 4. Create a device link session and deposit our identity
   *    (userId + keyVersion) into it
   * 5. Show the session code
   * 6. Poll for the plan key copies the source device stores
   * 7. Unwrap and keep each copy, then finish
   */
  const handleStartReceive = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    setStatusMessage("Generating encryption keys...");

    try {
      if (!userId) throw new Error("No user available");
      // An empty list that hasn't loaded would read as "nothing to link".
      // Say so, and load it again so the next tap can go ahead.
      if (!hasLoadedOwnedPlans) {
        refetchPlans().catch((refetchError: unknown) => {
          logger.error("Couldn't reload the plan list", refetchError);
        });
        throw new Error(PLANS_NOT_LOADED_MESSAGE);
      }

      // 1. The plans to link: owned plans this device can't unlock. With
      // none, an earlier attempt already brought every key over (the UI
      // just didn't reflect it), or this device was deactivated and kept
      // its keys (an account that owns no plan has none to keep). Either
      // way there is nothing to receive, so finish.
      const alreadyUnlocked = await resolveOwnedPlanDEKs({
        userId,
        planIds: ownedPlanIds,
        oldestPlanId: oldestOwnedPlanId,
        keys,
        content,
      });
      const pendingPlanIds = ownedPlanIds.filter(
        (planId) => !alreadyUnlocked.has(planId),
      );
      if (pendingPlanIds.length === 0) {
        // A deactivated device still needs a key the server lists as
        // active, and its own copy of each plan key under it. The person
        // started this flow, so it may register one here. A key that is
        // still active is kept, and a copy the server has is left alone.
        const device = await prepareDeviceKeyForRecovery(
          userId,
          keys,
          "linked",
        );
        await device.register();
        for (const [planId, dek] of alreadyUnlocked) {
          await uploadOwnDeviceCopy({ userId, planId, dek, keys });
        }
        queryClient.invalidateQueries({
          queryKey: queryKeys.crypto.deviceKeys(userId),
        });
        queryClient.invalidateQueries({
          queryKey: queryKeys.crypto.serverKeys(userId),
        });
        logger.info(
          "E2EE: Device already has its plan keys — treating as successful recovery",
        );
        await completeRecovery();
        setOutcome(NOTHING_LEFT_OUT);
        setIsComplete(true);
        setStatusMessage(null);
        return;
      }

      // 2. This device's key pair: the one it has when the server still
      // lists it as active, otherwise a new one. It is registered before the
      // code is shown, because the source device looks it up to wrap the
      // plan keys for it.
      const device = await prepareDeviceKeyForRecovery(userId, keys, "linked");
      setStatusMessage("Registering device...");
      const deviceKey = await device.register();
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.deviceKeys(userId),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.serverKeys(userId),
      });

      const privateKey = await getPrivateKey(userId);
      const keyRecord = (await keys.getMyKeys()).find(
        (key) => key.keyVersion === deviceKey.keyVersion,
      );
      if (!privateKey || !keyRecord) {
        throw new Error(
          "This device couldn\u2019t be registered. Please try again.",
        );
      }

      /**
       * The server's copies of owned plan DEKs wrapped for this device's key.
       */
      const listDeviceCopies = async (): Promise<DekRecord[]> => {
        const records = await keys.listDeks();
        return records.filter(
          (record) =>
            record.dekType === "device" &&
            record.keyVersion === deviceKey.keyVersion &&
            ownedPlanIds.includes(record.planId),
        );
      };

      // 3. Copies the server already holds for this key (a reused key has
      // them for the plans it unlocks). Only copies that are new or changed
      // after this were sent by the source device. Wrapping is randomized,
      // so a copy that was stored again always has different contents.
      const copiesBeforeLinking = new Map(
        (await listDeviceCopies()).map((copy) => [copy.id, copy.encryptedDek]),
      );

      // 4. Create a device link session and deposit our identity into it
      setStatusMessage("Creating link session...");
      const session = await keys.createDeviceLinkSession();
      const depositPayload = JSON.stringify({
        userId: keyRecord.userId,
        keyVersion: deviceKey.keyVersion,
      });
      // "encryptedPayload" is a legacy field name from the backend API — it
      // accepts arbitrary data. What we pass here is intentionally plaintext
      // (userId + keyVersion are not secrets).
      await keys.depositDeviceLink({
        sessionCode: session.sessionCode,
        encryptedPayload: depositPayload,
      });

      // 5. Show the session code
      setSessionCode(session.sessionCode);
      setExpiresAt(session.expiresAt);
      setStatusMessage("Waiting for source device...");

      // Generate QR code SVG for the session code
      const svg = await new Promise<string>((resolve, reject) => {
        QRCode.toString(
          session.sessionCode,
          { type: "svg", width: 200, errorCorrectionLevel: "H" },
          (err: Error | null | undefined, svgStr: string) => {
            if (err) reject(err);
            else resolve(svgStr);
          },
        );
      });
      setQrSvg(svg);

      /**
       * 7. Keep the copies that arrived and finish.
       * @param copiesByPlanId the copy received for each pending plan
       */
      const finishReceiving = async (
        copiesByPlanId: Map<string, DekRecord>,
      ) => {
        // 7a. Unwrap each copy and keep the DEK under its plan.
        // - The server doesn't record who stored a copy, so a key that
        //   opens none of the plan's encrypted items is not kept.
        // - A plan whose items can't be read right now is left for later:
        //   its copy stays on the server and is checked when the plan is
        //   next opened (see resolveOwnedPlanDEK).
        const receivedPlanIds: string[] = [];
        const uncheckedPlanIds: string[] = [];
        for (const [planId, copy] of copiesByPlanId) {
          let dek: CryptoKey;
          try {
            dek = await unwrapDEK(copy.encryptedDek, privateKey);
          } catch (unwrapError) {
            logger.error(
              "E2EE: Couldn't open a plan key copy from the source device",
              unwrapError,
              { planId },
            );
            continue;
          }
          try {
            if (await isDEKRuledOutByPlanData(dek, planId, content)) {
              logger.error(
                "E2EE: A linked plan key doesn't open the plan's data",
                undefined,
                { planId },
              );
              continue;
            }
          } catch (checkError) {
            logger.error(
              "E2EE: Couldn't check a linked plan key against the plan's data",
              checkError,
              { planId },
            );
            uncheckedPlanIds.push(planId);
            continue;
          }
          await storePlanDEK(dek, userId, planId);
          receivedPlanIds.push(planId);
        }
        if (receivedPlanIds.length === 0) {
          // Back to the start, with the countdown stopped
          setExpiresAt(null);
          setSessionCode(null);
          setQrSvg(null);
          setStatusMessage(null);
          setError(
            "We couldn\u2019t finish linking this device. Please try again.",
          );
          return;
        }

        // 7b. Reload the plan keys so the app sees them.
        await completeRecovery();

        // 7c. If the plan in use is still locked, open one that isn't, so
        // the user isn't sent straight back to recovery.
        const unlockedPlanIds = ownedPlanIds.filter(
          (planId) =>
            alreadyUnlocked.has(planId) || receivedPlanIds.includes(planId),
        );
        const openPlanStillLocked =
          activeOwnedPlanId !== null &&
          !unlockedPlanIds.includes(activeOwnedPlanId);
        const openedPlanId = openPlanStillLocked ? unlockedPlanIds[0] : null;
        if (openedPlanId) switchToOwnedPlan(openedPlanId);

        setOutcome({
          ...NOTHING_LEFT_OUT,
          stillLockedPlanIds: ownedPlanIds.filter(
            (planId) =>
              !unlockedPlanIds.includes(planId) &&
              !uncheckedPlanIds.includes(planId),
          ),
          uncheckedPlanIds,
          openedPlanId,
        });
        setExpiresAt(null);
        setIsComplete(true);
        setStatusMessage(null);
        logger.info("E2EE: Device linked successfully via DEK transfer", {
          receivedPlans: receivedPlanIds.length,
          ownedPlans: ownedPlanIds.length,
        });
      };

      // 6. Poll for the copies the source device stores for this key.
      // Done when every pending plan has one, or when some have arrived and
      // no more came for a couple of cycles.
      let isChecking = false;
      let arrivedCount = 0;
      let quietPolls = 0;
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(async () => {
        if (isChecking) return;
        isChecking = true;
        try {
          let copies: DekRecord[];
          try {
            copies = await listDeviceCopies();
          } catch {
            // Keep polling — a check that fails is tried again next cycle
            return;
          }

          // Copies sent by the source device, one per pending plan
          const arrived = new Map<string, DekRecord>();
          for (const copy of copies) {
            const isNewOrChanged =
              copiesBeforeLinking.get(copy.id) !== copy.encryptedDek;
            if (isNewOrChanged && pendingPlanIds.includes(copy.planId)) {
              arrived.set(copy.planId, copy);
            }
          }
          if (arrived.size === 0) return;

          if (arrived.size > arrivedCount) {
            arrivedCount = arrived.size;
            quietPolls = 0;
          } else {
            quietPolls += 1;
          }
          const hasEveryPlan = arrived.size === pendingPlanIds.length;
          const noMoreComing = quietPolls >= QUIET_POLLS_BEFORE_SETTLING;
          if (!hasEveryPlan && !noMoreComing) return;

          if (pollRef.current) clearInterval(pollRef.current);
          // The keys have arrived, so the code's countdown no longer matters.
          setExpiresAt(null);
          setStatusMessage("Finishing up...");
          await finishReceiving(arrived);
        } catch (finishError) {
          // Polling has stopped by now. Go back to the start so the user can
          // try again; keys that were already kept are found on the retry.
          logger.error("E2EE: Failed to finish device linking", finishError);
          setExpiresAt(null);
          setSessionCode(null);
          setQrSvg(null);
          setStatusMessage(null);
          setError("We couldn’t finish linking this device. Please try again.");
        } finally {
          isChecking = false;
        }
      }, POLL_INTERVAL_MS);
    } catch (err) {
      logger.error("E2EE: Failed to start device linking", err);
      setError(
        err instanceof Error ? err.message : "Failed to start receiving",
      );
      setStatusMessage(null);
    } finally {
      setIsLoading(false);
    }
  }, [
    keys,
    content,
    queryClient,
    refetchPlans,
    ownedPlanIds,
    hasLoadedOwnedPlans,
    oldestOwnedPlanId,
    activeOwnedPlanId,
    switchToOwnedPlan,
    userId,
    completeRecovery,
  ]);

  // Start receiving without a tap only when a screen in the app asked for
  // it (the recovery screen's "Link from Another Device"), and only once
  // the account's plans have loaded. Receiving registers a device key, so a
  // link from outside the app that opens this screen waits for the button.
  const startWasRequested = useRef<boolean | null>(null);
  const autoStarted = useRef(false);
  useEffect(() => {
    if (params.mode !== "receive") return;
    if (startWasRequested.current === null) {
      startWasRequested.current = takeLinkReceiveStart();
    }
    if (
      startWasRequested.current &&
      hasLoadedOwnedPlans &&
      !sessionCode &&
      !isComplete &&
      !isLoading &&
      !autoStarted.current
    ) {
      autoStarted.current = true;
      handleStartReceive();
    }
  }, [
    params.mode,
    hasLoadedOwnedPlans,
    sessionCode,
    isComplete,
    isLoading,
    handleStartReceive,
  ]);

  /**
   * SEND MODE (Device A — source):
   * 1. Find the owned plans this device can unlock (at least one is needed)
   * 2. Claim the session to get Device B's identity
   * 3. Look up Device B's public key among this account's device keys
   * 4. Wrap each of those plans' DEKs with it and store the copies, then
   *    the same for the deleted plans that can still be restored
   * 5. Re-wrap the DEKs of plans shared with us for Device B
   */
  const handleSendToDevice = useCallback(
    async (scannedCode?: string) => {
      const code = scannedCode ?? codeInputRef.current;
      if (!code.trim()) return;

      setIsLoading(true);
      setError(null);
      setStatusMessage("Claiming session...");

      try {
        if (!userId) throw new Error("No user available");
        if (ownedPlanIds.length === 0) throw new Error(NO_OWNED_PLAN_MESSAGE);

        // 1. The DEKs of the owned plans this device can unlock. Checked
        // before the session is claimed, so a device with nothing to give
        // doesn't use up the code.
        const planDEKs = await resolveOwnedPlanDEKs({
          userId,
          planIds: ownedPlanIds,
          oldestPlanId: oldestOwnedPlanId,
          keys,
          content,
        });
        if (planDEKs.size === 0) {
          throw new Error("Encryption keys not ready");
        }

        // 2. Claim the session
        const claimResponse = await keys.claimDeviceLink(code.trim());
        const { userId: newDeviceUserId, keyVersion: newDeviceKeyVersion } =
          JSON.parse(claimResponse.payload) as {
            userId: string;
            keyVersion: number;
          };

        // 3. The new device's public key. It must be one of this account's
        // own active device keys: plan keys are only ever linked to the
        // user's own devices, whatever the session code says.
        setStatusMessage("Fetching device key...");
        const myKeys = await keys.getMyKeys();
        const targetKey = myKeys.find(
          (key) =>
            key.keyVersion === newDeviceKeyVersion &&
            key.userId === newDeviceUserId &&
            key.keyType === "device" &&
            key.isActive,
        );

        if (!targetKey) {
          throw new Error("Could not find the new device's public key");
        }

        // 4. Wrap each plan's DEK with the new device's public key and
        // store the copy
        setStatusMessage("Encrypting keys for new device...");
        const recipientPubKey = await importPublicKey(targetKey.publicKey);
        const sentPlanIds: string[] = [];
        const failedPlanIds: string[] = [];
        let lastSendError: unknown = null;
        for (const [planId, dek] of planDEKs) {
          try {
            await keys.storeDek({
              planId,
              recipientId: newDeviceUserId,
              dekType: "device",
              encryptedDek: await wrapDEK(dek, recipientPubKey),
              keyVersion: newDeviceKeyVersion,
            });
            sentPlanIds.push(planId);
          } catch (sendError) {
            logger.error(
              "E2EE: Failed to store a plan key copy for the new device",
              sendError,
              { planId },
            );
            lastSendError = sendError;
            failedPlanIds.push(planId);
          }
        }
        if (sentPlanIds.length === 0) {
          throw lastSendError ?? new Error("Failed to link device");
        }

        // 4b. The plans the user deleted and can still restore: the new
        // device gets a copy of each one this device holds the key for, so
        // a restored plan opens there too. Best-effort.
        await shareDeletedPlanKeysWithDevice({
          userId,
          deletedPlanIds: await listDeletedPlanIds(plans),
          recipientPublicKey: recipientPubKey,
          keyVersion: newDeviceKeyVersion,
          keys,
        });

        // 5. Transfer shared plan DEKs (plans shared with us by others)
        const myKeyVersion = await getKeyVersion(userId);
        try {
          const sharedPlans = await keys.listDeks(); // All DEK records we have
          const myPrivateKey = await getPrivateKey(userId);
          if (myPrivateKey && myKeyVersion) {
            // For shared plans where WE are the recipient, unwrap with our key
            // and re-wrap for the new device
            const seenPlans = new Set<string>();
            for (const dek of sharedPlans) {
              if (
                dek.dekType === "contact" &&
                dek.keyVersion === myKeyVersion &&
                !seenPlans.has(dek.planId)
              ) {
                seenPlans.add(dek.planId);
                try {
                  const sharedDEK = await unwrapDEK(
                    dek.encryptedDek,
                    myPrivateKey,
                  );
                  const reWrapped = await wrapDEK(sharedDEK, recipientPubKey);
                  await keys.storeDek({
                    planId: dek.planId,
                    recipientId: newDeviceUserId,
                    dekType: "contact",
                    encryptedDek: reWrapped,
                    keyVersion: newDeviceKeyVersion,
                  });
                  logger.info(
                    "E2EE: Shared plan DEK transferred to new device",
                    { planId: dek.planId },
                  );
                } catch (dekErr) {
                  // Non-fatal: new device won't have this shared plan's DEK
                  logger.warn("E2EE: Failed to transfer shared plan DEK", {
                    planId: dek.planId,
                    error: dekErr,
                  });
                }
              }
            }
          }
        } catch (sharedErr) {
          // Non-fatal: own plan DEKs were already transferred
          logger.warn("E2EE: Failed to transfer shared plan DEKs", {
            error: sharedErr,
          });
        }

        setOutcome({
          ...NOTHING_LEFT_OUT,
          notIncludedPlanIds: ownedPlanIds.filter(
            (planId) => !planDEKs.has(planId),
          ),
          failedPlanIds,
        });
        setIsComplete(true);
        setStatusMessage(null);
        logger.info("E2EE: DEK sent to new device", {
          newDeviceUserId,
          newDeviceKeyVersion,
          senderKeyVersion: myKeyVersion,
          sentPlans: sentPlanIds.length,
          ownedPlans: ownedPlanIds.length,
        });
      } catch (err) {
        logger.error("E2EE: Failed to link device", err);
        setError(err instanceof Error ? err.message : "Failed to link device");
        setStatusMessage(null);
      } finally {
        setIsLoading(false);
      }
    },
    [keys, plans, content, ownedPlanIds, oldestOwnedPlanId, userId],
  );

  // ── Notes for the success screen (plans that were left out) ──────────

  /**
   * Name the plans with the given ids for a sentence.
   * @returns the joined names and whether there are several, or null if none
   */
  const namePlans = (planIds: string[]) => {
    const names = getOwnedPlanNames(ownedPlans, planIds);
    if (names.length === 0) return null;
    return { names: formatNameList(names), several: names.length > 1 };
  };

  const outcomeNotes: string[] = [];
  const notIncluded = namePlans(outcome.notIncludedPlanIds);
  if (notIncluded) {
    outcomeNotes.push(
      notIncluded.several
        ? `${notIncluded.names} weren\u2019t included because they aren\u2019t available on this device yet.`
        : `${notIncluded.names} wasn\u2019t included because it isn\u2019t available on this device yet.`,
    );
  }
  const failed = namePlans(outcome.failedPlanIds);
  if (failed) {
    outcomeNotes.push(
      failed.several
        ? `${failed.names} couldn\u2019t be sent. You can link the device again to add them.`
        : `${failed.names} couldn\u2019t be sent. You can link the device again to add it.`,
    );
  }
  const stillLocked = namePlans(outcome.stillLockedPlanIds);
  if (stillLocked) {
    const openedPlan = ownedPlans.find(
      (plan) => plan.id === outcome.openedPlanId,
    );
    const opened = openedPlan
      ? ` ${getOwnedPlanName(openedPlan)} is open for now.`
      : "";
    outcomeNotes.push(
      (stillLocked.several
        ? `${stillLocked.names} aren\u2019t available on this device yet. Your other device may not have access to them, or it may need an app update.`
        : `${stillLocked.names} isn\u2019t available on this device yet. Your other device may not have access to it, or it may need an app update.`) +
        opened,
    );
  }

  const unchecked = namePlans(outcome.uncheckedPlanIds);
  if (unchecked) {
    outcomeNotes.push(
      unchecked.several
        ? `${unchecked.names} couldn\u2019t be checked just now. They will unlock when you open them.`
        : `${unchecked.names} couldn\u2019t be checked just now. It will unlock when you open it.`,
    );
  }
  // Linking moves the keys of plans the account owns. A plan someone else
  // shared needs its owner to share the key with this device.
  if (mode === "receive" && (sharedPlans?.length ?? 0) > 0) {
    outcomeNotes.push(
      "A plan someone shared with you may stay locked on this device until they share it with you again.",
    );
  }

  if (isComplete) {
    return (
      <>
        <Stack.Screen
          options={{
            title: mode === "receive" ? "Link This Device" : "Add a New Device",
          }}
        />
        <View style={styles.successContainer}>
          <View style={styles.successIcon}>
            <Ionicons
              name="checkmark-circle"
              size={64}
              color={colors.success}
            />
          </View>
          <Text style={styles.successTitle}>This Device Is Ready</Text>
          <Text style={styles.successDescription}>
            {mode === "receive"
              ? "Your device now has access to your encrypted information."
              : "The new device now has access to your encrypted information."}
          </Text>
          {outcomeNotes.map((note) => (
            <View key={note} style={[styles.warningCard, styles.successNote]}>
              <Ionicons
                name="information-circle-outline"
                size={18}
                color={colors.textSecondary}
              />
              <Text style={styles.warningText}>{note}</Text>
            </View>
          ))}
          <Pressable
            style={styles.doneButton}
            onPress={() =>
              // Receive mode is opened over the recovery screen, with or
              // without the app under it: showTab leaves one copy of the app.
              params.mode === "receive"
                ? showTab("/(app)/(tabs)/home")
                : router.back()
            }
            accessibilityRole="button"
            accessibilityLabel="Done"
          >
            <Text style={styles.doneButtonText}>Done</Text>
          </Pressable>
        </View>
      </>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: mode === "receive" ? "Link This Device" : "Add a New Device",
          headerBackTitle: "Back",
        }}
      />
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.xl },
        ]}
      >
        {mode === "send" && (
          <>
            <Text style={styles.heading}>Scan Your New Device</Text>
            <Text style={styles.body}>
              Scan the code shown on your new device to give it access to your
              encrypted information.
            </Text>

            {showManualInput ? (
              <>
                <Pressable
                  style={styles.backLink}
                  onPress={() => setShowManualInput(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Back to scanner"
                  hitSlop={8}
                >
                  <Ionicons
                    name="arrow-back"
                    size={16}
                    color={colors.primary}
                  />
                  <Text style={styles.backLinkText}>Back to scanner</Text>
                </Pressable>

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>SESSION CODE</Text>
                  <TextInput
                    style={styles.input}
                    value={codeInput}
                    onChangeText={(text) => {
                      setCodeInput(text);
                      codeInputRef.current = text;
                    }}
                    placeholder="Enter code from new device"
                    placeholderTextColor={colors.textTertiary}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoFocus
                  />
                </View>

                <Pressable
                  style={[
                    styles.primaryButton,
                    (!codeInput.trim() || isLoading) &&
                      styles.primaryButtonDisabled,
                  ]}
                  onPress={() => handleSendToDevice()}
                  disabled={!codeInput.trim() || isLoading}
                  accessibilityRole="button"
                  accessibilityLabel="Authorize device"
                >
                  {isLoading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryButtonText}>
                      Authorize Device
                    </Text>
                  )}
                </Pressable>
              </>
            ) : (
              <>
                <View style={styles.cameraContainer}>
                  {permission?.granted ? (
                    <CameraView
                      style={styles.camera}
                      barcodeScannerSettings={{
                        barcodeTypes: ["qr"],
                      }}
                      onBarcodeScanned={
                        scanned
                          ? undefined
                          : (result) => {
                              setScanned(true);
                              setCodeInput(result.data);
                              codeInputRef.current = result.data;
                              handleSendToDevice(result.data);
                            }
                      }
                    />
                  ) : (
                    <View style={styles.cameraPermission}>
                      <Ionicons
                        name="camera-outline"
                        size={40}
                        color={colors.textTertiary}
                      />
                      <Text style={styles.cameraPermissionText}>
                        Camera access is needed to scan the QR code
                      </Text>
                      <Pressable
                        style={styles.secondaryButton}
                        accessibilityRole="button"
                        accessibilityLabel="Allow camera access"
                        onPress={async () => {
                          const result = await requestPermission();
                          if (!result.granted) {
                            setError(
                              "Camera permission is required to scan the QR code.",
                            );
                          }
                        }}
                      >
                        <Text style={styles.secondaryButtonText}>
                          Allow Camera
                        </Text>
                      </Pressable>
                    </View>
                  )}
                </View>

                <Pressable
                  style={styles.manualEntryLink}
                  onPress={() => setShowManualInput(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Type code manually"
                  hitSlop={8}
                >
                  <Text style={styles.manualEntryText}>Type code manually</Text>
                </Pressable>
              </>
            )}

            {statusMessage && (
              <View style={styles.statusCard}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={styles.statusText}>{statusMessage}</Text>
              </View>
            )}
          </>
        )}

        {mode === "receive" && (
          <>
            <Text style={styles.heading}>Show Code to Other Device</Text>
            <Text style={styles.body}>
              Scan this code with a device that already has access to your
              account. This securely allows the new device to access your
              information.
            </Text>

            {sessionCode ? (
              <>
                <View style={styles.tokenCard}>
                  {qrSvg && (
                    <View style={styles.qrContainer}>
                      <SvgXml xml={qrSvg} />
                    </View>
                  )}
                  <Text style={styles.tokenLabel}>SESSION CODE</Text>
                  <Text style={styles.tokenFallback} selectable>
                    {sessionCode}
                  </Text>
                  {expiresAt && (
                    <Text style={styles.tokenTimer}>
                      {secondsLeft <= 0
                        ? "Expired"
                        : `Expires in ${secondsLeft}s`}
                    </Text>
                  )}
                </View>

                {statusMessage && (
                  <View style={styles.statusCard}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={styles.statusText}>{statusMessage}</Text>
                  </View>
                )}

                <View style={styles.warningCard}>
                  <Ionicons
                    name="information-circle-outline"
                    size={18}
                    color={colors.textSecondary}
                  />
                  <Text style={styles.warningText}>
                    Your private access stays on your devices.
                  </Text>
                </View>
              </>
            ) : (
              <Pressable
                style={[
                  styles.primaryButton,
                  (isLoading || isPlanListLoading) &&
                    styles.primaryButtonDisabled,
                ]}
                onPress={handleStartReceive}
                // Waits while the plan list loads. When it failed to load,
                // a tap says so (see handleStartReceive).
                disabled={isLoading || isPlanListLoading}
                accessibilityRole="button"
                accessibilityLabel="Generate session code"
              >
                {isLoading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryButtonText}>
                    Generate Session Code
                  </Text>
                )}
              </Pressable>
            )}
          </>
        )}

        {error && (
          <View style={styles.errorCard}>
            <Ionicons name="alert-circle" size={16} color={colors.error} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  heading: {
    fontFamily: typography.fontFamily.serifSemiBold,
    fontSize: typography.sizes.displayMedium,
    color: colors.textPrimary,
  },
  body: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
    lineHeight: typography.sizes.body * typography.lineHeights.relaxed,
  },
  backLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  backLinkText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.bodySmall,
    color: colors.primary,
  },
  tokenCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: spacing.lg,
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tokenLabel: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.label,
    color: colors.textSecondary,
    letterSpacing: 1,
  },
  qrContainer: {
    paddingVertical: spacing.sm,
  },
  tokenFallback: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.bodySmall,
    color: colors.textTertiary,
    letterSpacing: 1,
  },
  tokenTimer: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.caption,
    color: colors.textTertiary,
  },
  statusCard: {
    flexDirection: "row",
    gap: spacing.sm,
    backgroundColor: `${colors.primary}10`,
    borderRadius: 12,
    padding: spacing.md,
    alignItems: "center",
  },
  statusText: {
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
  },
  warningCard: {
    flexDirection: "row",
    gap: spacing.sm,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: 12,
    padding: spacing.md,
    alignItems: "center",
  },
  warningText: {
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
  },
  inputGroup: {
    gap: spacing.xs,
  },
  label: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.label,
    color: colors.textSecondary,
    letterSpacing: 1,
  },
  input: {
    height: 52,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: spacing.md,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textPrimary,
    backgroundColor: colors.surface,
  },
  cameraContainer: {
    height: 280,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "#000",
  },
  camera: {
    flex: 1,
  },
  cameraPermission: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.md,
    padding: spacing.lg,
  },
  cameraPermissionText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textTertiary,
    textAlign: "center",
  },
  secondaryButton: {
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 25,
    height: 44,
    paddingHorizontal: spacing.lg,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButtonText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.bodySmall,
    color: colors.primary,
  },
  manualEntryLink: {
    alignItems: "center",
    paddingVertical: spacing.sm,
  },
  manualEntryText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.bodySmall,
    color: colors.primary,
    textDecorationLine: "underline",
  },
  primaryButton: {
    backgroundColor: colors.primary,
    borderRadius: 25,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryButtonDisabled: {
    opacity: 0.5,
  },
  primaryButtonText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.body,
    color: "#FFFFFF",
  },
  errorCard: {
    flexDirection: "row",
    gap: spacing.sm,
    backgroundColor: `${colors.error}10`,
    borderRadius: 12,
    padding: spacing.md,
    alignItems: "center",
  },
  errorText: {
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.error,
  },
  successContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background,
    padding: spacing.lg,
    gap: spacing.md,
  },
  successIcon: {
    marginBottom: spacing.sm,
  },
  successTitle: {
    fontFamily: typography.fontFamily.serifSemiBold,
    fontSize: typography.sizes.displayMedium,
    color: colors.textPrimary,
  },
  successDescription: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
    textAlign: "center",
    lineHeight: typography.sizes.body * typography.lineHeights.relaxed,
    paddingHorizontal: spacing.lg,
  },
  successNote: {
    alignSelf: "stretch",
  },
  doneButton: {
    backgroundColor: colors.primary,
    borderRadius: 25,
    height: 52,
    paddingHorizontal: spacing.xxl,
    alignItems: "center",
    justifyContent: "center",
    marginTop: spacing.lg,
  },
  doneButtonText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.body,
    color: "#FFFFFF",
  },
});
