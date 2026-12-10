/**
 * useKeyBackupNudge Hook
 *
 * Three-state nudge system for key backup:
 * - not_dismissed: modal shows when threshold met
 * - modal_shown: guidance card shows on home screen
 * - silenced: nothing shows (re-nudge after RE_NUDGE_DELTA more entries)
 *
 * The nudge is about the plan that is open: does this plan have a way back?
 * Its state is kept per plan, so a plan left without a backup on purpose is
 * brought up once on that plan and never on the person's other plans.
 */

import { useOptionalCrypto } from "@/lib/crypto/CryptoProvider";
import { useAuth } from "@clerk/expo";
import { useCallback } from "react";

import { useKeyValue, useUserStorageValue } from "@/contexts/KeyValueContext";
import { usePlan } from "@/data/PlanProvider";
import { describeBackupNudge, isPlanBackedUp } from "@/lib/escrowPlans";
import { useQuery } from "@tanstack/react-query";
import { getHasEncryptionKeysQueryOptions } from "./queries/useCryptoQueries";
import { useEntryCountsQuery } from "./queries/useEntriesQuery";

/** Number of entries required before showing the backup nudge */
const NUDGE_THRESHOLD = 3;

/** Re-nudge threshold: show again after this many additional entries */
const RE_NUDGE_DELTA = 5;

type NudgeState = "not_dismissed" | "modal_shown" | "silenced";

/** Per-plan AsyncStorage key for nudge state */
export function nudgeStateKey(planId: string) {
  return `e2ee_backup_nudge_state_${planId}`;
}

/** Per-plan AsyncStorage key for the entry count when silenced */
function silencedAtCountKey(planId: string) {
  return `e2ee_backup_nudge_silenced_at_count_${planId}`;
}

export interface UseKeyBackupNudgeReturn {
  /** Whether to present the bottom sheet modal */
  showModal: boolean;
  /** Whether to show the guidance card on the home screen */
  showGuidanceCard: boolean;
  /**
   * What the nudge says when the account owns several plans: a sentence
   * naming the open plan. Null for an account with one plan, where the
   * modal and the card keep their own wording.
   */
  body: string | null;
  /** Called when the modal is dismissed (swipe away or action button tap) */
  onModalDismissed: () => void;
  /** Called when user taps "Maybe later" (modal) or "Not now" (guidance card) */
  onSilence: () => void;
  /** Whether the check is still loading */
  isLoading: boolean;
}

export function useKeyBackupNudge(): UseKeyBackupNudgeReturn {
  const crypto = useOptionalCrypto();
  const { userId } = useAuth();
  const { userStorage } = useKeyValue();
  const { plan, planId, ownedPlans, isViewingSharedPlan } = usePlan();
  const { data: entryCounts } = useEntryCountsQuery();

  const hasEncryptionKeysQueryOptions =
    getHasEncryptionKeysQueryOptions(userId);
  const { data: hasEncryptionKeys, isLoading: hasEncryptionKeysLoading } =
    useQuery({
      ...hasEncryptionKeysQueryOptions,
      enabled: hasEncryptionKeysQueryOptions.enabled && crypto?.isReady,
    });

  const resolvedNudgeStateKey = nudgeStateKey(planId ?? "unknown_plan_id");
  const resolveSilencedAtCountKey = silencedAtCountKey(
    planId ?? "unknown_plan_id",
  );

  const nudgeState = useUserStorageValue({
    key: resolvedNudgeStateKey,
    get: (s) =>
      (s.getString(resolvedNudgeStateKey) as NudgeState | undefined) ??
      "not_dismissed",
  });
  const setNudgeState = useCallback(
    (state: NudgeState) => {
      userStorage.set(resolvedNudgeStateKey, state);
    },
    [resolvedNudgeStateKey, userStorage],
  );

  const silencedAtCount = (() => {
    if (!planId) return null;
    const silencedAtStr = userStorage.getString(resolveSilencedAtCountKey);
    return silencedAtStr ? parseInt(silencedAtStr) : null;
  })();

  // Calculate total entry count
  const totalEntries = entryCounts
    ? Object.values(entryCounts).reduce((sum, count) => sum + count, 0)
    : 0;

  // Check if the open plan already has a backup.
  // - If backup status hasn't loaded yet (e.g. network error), or doesn't
  //   list the plan yet, treat as unknown so we don't falsely nudge the user.
  // - Backed up means this plan: Legacy Made recovery is on for it, or the
  //   recovery document opens it. The person's other plans don't count
  //   either way; each is asked about when it is the open one.
  const backupStatusLoaded = !!crypto?.isReady && !!crypto?.backupStatusLoaded;
  const hasBackup: boolean | undefined =
    crypto && planId ? isPlanBackedUp(crypto.backupStatus, planId) : undefined;

  const nudgeThresholdMet = totalEntries >= NUDGE_THRESHOLD;

  const showNudge = (() => {
    if (
      isViewingSharedPlan ||
      !hasEncryptionKeys ||
      !backupStatusLoaded ||
      hasBackup !== false
    )
      return false;

    if (nudgeState !== "silenced" && nudgeThresholdMet) return true;

    if (
      nudgeState === "silenced" &&
      silencedAtCount &&
      totalEntries > silencedAtCount + RE_NUDGE_DELTA
    )
      return true;

    return false;
  })();

  const onModalDismissed = useCallback(() => {
    setNudgeState("modal_shown");
  }, [setNudgeState]);

  const onSilence = useCallback(() => {
    setNudgeState("silenced");
    userStorage.set(resolveSilencedAtCountKey, String(totalEntries));
  }, [userStorage, setNudgeState, resolveSilencedAtCountKey, totalEntries]);

  // Never show on shared plans — backup keys are only relevant to the plan owner.
  // (Older behavior, left as it is: once silenced, neither of these can be
  // true, so the re-nudge branch above shows nothing.)
  const showModal = showNudge && nudgeState === "not_dismissed";
  const showGuidanceCard = showNudge && nudgeState === "modal_shown";

  return {
    showModal,
    showGuidanceCard,
    body:
      plan && !isViewingSharedPlan
        ? describeBackupNudge(plan, ownedPlans.length)
        : null,
    onModalDismissed,
    onSilence,
    isLoading: hasEncryptionKeysLoading,
  };
}
