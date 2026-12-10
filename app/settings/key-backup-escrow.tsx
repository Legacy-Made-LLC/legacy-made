/**
 * Key Backup - Legacy Made Escrow
 *
 * The user opts in to having Legacy Made store their DEKs (encrypted with AWS KMS).
 * Includes clear disclosure about what this means for privacy.
 *
 * Recovery is set plan by plan:
 * - An account with one owned plan sees one on/off for that plan. It is
 *   the plan's own switch in another layout (usePlanEscrowSwitch), so it
 *   asks before turning off and shows a change made on the plan's page.
 * - An account with several owned plans sees one switch per plan (the same
 *   switch as on each plan's page, see PlanRecoverySwitch).
 * - A plan with the switch off is the owner's choice. Nothing here calls it
 *   a gap or asks for it to be added.
 *
 * Nothing here spins without end. When the plans or the settings can't be
 * read, the screen says so in place of them and offers another try (see
 * SettingsUnavailable).
 */

import type { Plan } from "@/api/types";
import {
  confirmTurnOffPlanRecovery,
  getPlanRecoveryNotes,
  PlanRecoverySwitch,
  useAnnounceRecoveryError,
} from "@/components/plans/PlanRecoverySwitch";
import { keyBackupStyles as shared } from "@/components/settings/keyBackupStyles";
import { Button } from "@/components/ui/Button";
import { colors, spacing, typography } from "@/constants/theme";
import { usePlan } from "@/data/PlanProvider";
import { usePlanEscrowSwitch } from "@/hooks/usePlanEscrowSwitch";
import { useCrypto } from "@/lib/crypto/CryptoProvider";
import {
  getOwnedPlanName,
  getOwnedPlanNameInSentence,
} from "@/lib/planDisplay";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@clerk/expo";
import { Ionicons } from "@expo/vector-icons";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export default function KeyBackupEscrowScreen() {
  const { ownedPlans } = usePlan();

  return (
    <>
      <Stack.Screen options={{ title: "Recovery With Legacy Made" }} />
      {ownedPlans.length > 1 ? (
        <SeveralPlansRecovery ownedPlans={ownedPlans} />
      ) : ownedPlans.length === 1 ? (
        <OnePlanRecovery plan={ownedPlans[0]} />
      ) : (
        <NoPlanRecovery />
      )}
    </>
  );
}

/** What both layouts say at the bottom of the screen. */
function RecoveryDisclaimer() {
  return (
    <Text style={styles.disclaimer}>
      Your recovery backup is only used if you request help restoring your
      account. Legacy Made will never access your information without your
      permission.
    </Text>
  );
}

/**
 * Why the recovery settings can't be shown yet:
 * - "reading": what they wait on is being read, and that ends by itself
 * - "needs_plan_key": the plan in use is locked on this device. The
 *   settings are read once its key is here, so trying again can't help.
 * - "stopped": nothing is being read (a read failed, or the device is
 *   offline), so another try can help
 */
type SettingReadState = "reading" | "needs_plan_key" | "stopped";

/** See useSettingRead. */
interface SettingRead {
  readState: SettingReadState;
  /** True while a try started by `retry` is running */
  isRetrying: boolean;
  /** Read the plan's key (when it isn't here) and the settings again */
  retry: () => Promise<void>;
}

/**
 * What stands between the screen and settings it can't show yet, and a way
 * to try again.
 *
 * The settings (the backup status) are read only once the key of the plan
 * in use is on this device. So they can stay unread for as long as that
 * plan is locked here, its key couldn't be checked, or the device is
 * offline. Only ask this while the settings aren't known.
 */
function useSettingRead(): SettingRead {
  const { userId } = useAuth();
  const { activeOwnedPlanId } = usePlan();
  const {
    isReady: isKeyReady,
    isLoading: isKeyLoading,
    needsRecovery,
  } = useCrypto();
  const queryClient = useQueryClient();
  // Key and backup reads that are running now. A read paused while offline
  // isn't counted, so it doesn't keep the screen waiting.
  const runningReadCount = useIsFetching({ queryKey: queryKeys.crypto.all() });
  const [isRetrying, setIsRetrying] = useState(false);

  const retry = async () => {
    setIsRetrying(true);
    // No catch: these refetches report a failure through the query, they
    // don't throw.
    try {
      // 1. The key of the plan in use, when it isn't here: the settings
      //    aren't read without it.
      if (!isKeyReady && userId) {
        await queryClient.refetchQueries({
          queryKey: queryKeys.crypto.planDeks(userId),
        });
        if (activeOwnedPlanId) {
          await queryClient.refetchQueries({
            queryKey: queryKeys.crypto.e2eeStatus(activeOwnedPlanId),
          });
        }
      }
      // 2. The settings themselves. (When the key has only just arrived,
      //    they are read by themselves a moment later.)
      await queryClient.refetchQueries({
        queryKey: queryKeys.crypto.backupStatusAll(),
      });
    } finally {
      setIsRetrying(false);
    }
  };

  // While a try runs, the notice stays and its button shows the progress.
  const readState: SettingReadState = isRetrying
    ? "stopped"
    : isKeyLoading || runningReadCount > 0
      ? "reading"
      : needsRecovery
        ? "needs_plan_key"
        : "stopped";

  return { readState, isRetrying, retry };
}

/** A calm inline notice, with a "Try Again" button when a try can help. */
function InlineNotice({
  message,
  onRetry,
  isRetrying = false,
}: {
  message: string;
  /** Left out when trying again can't help */
  onRetry?: () => void;
  /** True while the try is running: the button shows a spinner */
  isRetrying?: boolean;
}) {
  return (
    <View style={styles.notice}>
      <View style={shared.noticeCard}>
        <Ionicons
          name="information-circle-outline"
          size={16}
          color={colors.primary}
        />
        <Text style={shared.noticeText}>{message}</Text>
      </View>
      {onRetry ? (
        <Button
          title="Try Again"
          variant="secondary"
          onPress={onRetry}
          loading={isRetrying}
        />
      ) : null}
    </View>
  );
}

/**
 * Shown in place of recovery settings that aren't known: a spinner while
 * they are being read, otherwise what is needed (see SettingReadState).
 *
 * @param read the layout's useSettingRead
 * @param stoppedMessage what to say when the read stopped
 * @param loadingLabel what a screen reader says for the spinner
 */
function SettingsUnavailable({
  read: { readState, isRetrying, retry },
  stoppedMessage,
  loadingLabel,
}: {
  read: SettingRead;
  stoppedMessage: string;
  loadingLabel: string;
}) {
  const { activeOwnedPlan } = usePlan();

  if (readState === "reading") {
    return (
      <ActivityIndicator
        style={styles.loading}
        color={colors.primary}
        accessibilityLabel={loadingLabel}
      />
    );
  }

  if (readState === "needs_plan_key" && activeOwnedPlan) {
    return (
      <InlineNotice
        message={`${getOwnedPlanNameInSentence(activeOwnedPlan, "start")} isn’t on this device yet. Open it to restore it here, then come back to this screen.`}
      />
    );
  }

  return (
    <InlineNotice
      message={stoppedMessage}
      onRetry={retry}
      isRetrying={isRetrying}
    />
  );
}

/**
 * Several owned plans: a short intro, then one switch per plan.
 * @param ownedPlans every plan the user owns, in the Plans tab's order
 */
function SeveralPlansRecovery({ ownedPlans }: { ownedPlans: Plan[] }) {
  const insets = useSafeAreaInsets();
  const { backupStatusState } = useCrypto();
  const settingRead = useSettingRead();

  // The settings haven't been read and nothing is reading them: every row
  // would spin without end, so one notice takes their place. (A read that
  // failed is said by each row, as before.)
  const isReadStalled =
    backupStatusState === "loading" && settingRead.readState !== "reading";

  // The user's own plan first, then the plans they manage in list order.
  const plansInOrder = [
    ...ownedPlans.filter((plan) => plan.planType === "self"),
    ...ownedPlans.filter((plan) => plan.planType !== "self"),
  ];

  return (
    <ScrollView
      style={shared.container}
      contentContainerStyle={[
        shared.content,
        { paddingBottom: insets.bottom + spacing.xl },
      ]}
    >
      <Text style={styles.intro}>
        Legacy Made can securely store a protected recovery backup for each
        plan. Choose the plans you’d like it for.
      </Text>

      {isReadStalled ? (
        <SettingsUnavailable
          read={settingRead}
          stoppedMessage="We couldn’t load these settings just now."
          loadingLabel="Loading Legacy Made recovery"
        />
      ) : (
        plansInOrder.map((plan) => (
          <View key={plan.id} style={[shared.statusBanner, styles.planCard]}>
            <PlanRecoverySwitch plan={plan} title={getOwnedPlanName(plan)} />
          </View>
        ))
      )}

      <RecoveryDisclaimer />
    </ScrollView>
  );
}

/**
 * @param isoDate an ISO timestamp
 * @returns the date as "Dec 3, 2026"
 */
function formatDate(isoDate: string): string {
  return new Date(isoDate).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * One owned plan: a single on/off for it.
 *
 * Driven by the plan's switch (usePlanEscrowSwitch), the same as the row on
 * the plan's page. So the two always show the same setting, and a change
 * started on either one shows as saving, or as failed, on both.
 *
 * @param plan the one plan the user owns
 */
function OnePlanRecovery({ plan }: { plan: Plan }) {
  const insets = useSafeAreaInsets();
  const { backupStatus } = useCrypto();
  const planSwitch = usePlanEscrowSwitch(plan);
  const {
    state,
    isOn,
    since,
    isPending,
    needsKeyOnThisDevice,
    isCheckingKey,
    turnOn,
    turnOff,
  } = planSwitch;

  const notes = getPlanRecoveryNotes(plan, planSwitch);
  useAnnounceRecoveryError(notes.error);
  // Only shown while the setting isn't known (see SettingsUnavailable).
  const settingRead = useSettingRead();

  // Wording only: after turning it off on this visit, the screen says what
  // that means. Whether it is on or off always comes from the switch.
  const [wasTurnedOffHere, setWasTurnedOffHere] = useState(false);

  const handleTurnOn = () => {
    setWasTurnedOffHere(false);
    turnOn();
  };

  // Turning off asks first, with the same question as the plan's own switch
  // (see PlanRecoverySwitch): it removes a way back into the plan.
  const confirmTurnOff = () => {
    confirmTurnOffPlanRecovery(plan, () => {
      setWasTurnedOffHere(true);
      turnOff();
    });
  };

  // The setting is known once it has been read. While this device is then
  // checked for the plan's key, the screen already shows "off".
  const isSettingKnown = state === "ready" || isCheckingKey;
  const isActionBusy = isPending || isCheckingKey;

  const stateConfig = isOn
    ? {
        bannerIcon: "checkmark-circle" as const,
        bannerIconColor: colors.success,
        bannerTitle: "Legacy Made recovery is turned on",
        bannerDate: since ? `Turned on ${formatDate(since)}` : null,
        prompt: "Changed your mind about Legacy Made storing your key?",
        actionIcon: "close-circle-outline" as const,
        actionIconColor: colors.error,
        actionTitle: "Turn Off Recovery",
        actionDescription:
          "Legacy Made will no longer store a copy of your key. You’ll need another recovery method if you lose your device.",
        actionOnPress: confirmTurnOff,
        actionDisabled: isActionBusy,
      }
    : {
        bannerIcon: "close-circle" as const,
        bannerIconColor: colors.textTertiary,
        bannerTitle: wasTurnedOffHere
          ? "Legacy Made recovery is turned off"
          : "Legacy Made recovery is off",
        bannerDate: backupStatus.escrow.removedAt
          ? `Turned off ${formatDate(backupStatus.escrow.removedAt)}`
          : null,
        prompt: wasTurnedOffHere
          ? "Legacy Made no longer stores a recovery backup. If you lose access to your device, you’ll need another recovery method to get back in."
          : "Legacy Made can securely store a protected recovery backup.",
        actionIcon: "checkmark-circle-outline" as const,
        actionIconColor: colors.primary,
        actionTitle: "Turn On Recovery",
        actionDescription:
          "Legacy Made stores a protected recovery backup used only if you request help restoring your account.",
        actionOnPress: handleTurnOn,
        // Turning on needs the plan's key on this device.
        actionDisabled: isActionBusy || needsKeyOnThisDevice,
      };

  return (
    <ScrollView
      style={shared.container}
      contentContainerStyle={[
        shared.content,
        { paddingBottom: insets.bottom + spacing.xl },
      ]}
    >
      {isSettingKnown ? (
        <>
          <View style={shared.statusBanner}>
            <Ionicons
              name={stateConfig.bannerIcon}
              size={22}
              color={stateConfig.bannerIconColor}
            />
            <View style={shared.statusBannerContent}>
              <Text style={shared.statusBannerTitle}>
                {stateConfig.bannerTitle}
              </Text>
              {stateConfig.bannerDate && (
                <Text style={shared.statusBannerDate}>
                  {stateConfig.bannerDate}
                </Text>
              )}
            </View>
          </View>

          <Text style={shared.guidedPrompt}>{stateConfig.prompt}</Text>

          {notes.key && (
            <View style={shared.noticeCard}>
              <Ionicons
                name="information-circle-outline"
                size={16}
                color={colors.primary}
              />
              <Text style={shared.noticeText}>{notes.key}</Text>
            </View>
          )}

          {notes.error && (
            <View style={shared.errorCard}>
              <Ionicons name="alert-circle" size={16} color={colors.error} />
              <Text
                style={shared.errorText}
                // Android reads a new note aloud by itself; iOS is told by
                // useAnnounceRecoveryError.
                accessibilityLiveRegion="polite"
              >
                {notes.error}
              </Text>
            </View>
          )}

          <Pressable
            style={({ pressed }) => [
              shared.optionCard,
              pressed && shared.optionCardPressed,
              needsKeyOnThisDevice && styles.actionUnavailable,
            ]}
            onPress={stateConfig.actionOnPress}
            disabled={stateConfig.actionDisabled}
            accessibilityRole="button"
            accessibilityState={{
              disabled: stateConfig.actionDisabled,
              busy: isActionBusy,
            }}
          >
            <View style={shared.optionIcon}>
              {isActionBusy ? (
                <ActivityIndicator color={stateConfig.actionIconColor} />
              ) : (
                <Ionicons
                  name={stateConfig.actionIcon}
                  size={22}
                  color={stateConfig.actionIconColor}
                />
              )}
            </View>
            <View style={shared.optionContent}>
              <Text style={shared.optionTitle}>{stateConfig.actionTitle}</Text>
              <Text style={shared.optionDescription}>
                {stateConfig.actionDescription}
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={20}
              color={colors.textTertiary}
              style={shared.chevron}
            />
          </Pressable>
        </>
      ) : (
        // Not known: nothing is said about on or off. A spinner while it is
        // being read; otherwise what is needed, never a spinner without end.
        <SettingsUnavailable
          read={settingRead}
          stoppedMessage="We couldn’t load this setting just now."
          loadingLabel={`Loading Legacy Made recovery for ${getOwnedPlanNameInSentence(plan)}`}
        />
      )}

      <RecoveryDisclaimer />
    </ScrollView>
  );
}

/**
 * No owned plan to show a setting for: the plans are still loading, they
 * couldn't be loaded, or the account owns none.
 */
function NoPlanRecovery() {
  const insets = useSafeAreaInsets();
  const { hasLoadedOwnedPlans, isLoading, refetch } = usePlan();
  const [isRetrying, setIsRetrying] = useState(false);

  const retry = async () => {
    setIsRetrying(true);
    // No catch: the plans' refetch reports a failure through `error` on
    // usePlan, it doesn't throw. It doesn't wait for a connection either.
    try {
      await refetch();
    } finally {
      setIsRetrying(false);
    }
  };

  return (
    <ScrollView
      style={shared.container}
      contentContainerStyle={[
        shared.content,
        { paddingBottom: insets.bottom + spacing.xl },
      ]}
    >
      {hasLoadedOwnedPlans ? (
        <Text style={shared.guidedPrompt}>
          Legacy Made can securely store a protected recovery backup.
        </Text>
      ) : isLoading && !isRetrying ? (
        // The first load, which ends by itself.
        <ActivityIndicator
          style={styles.loading}
          color={colors.primary}
          accessibilityLabel="Loading your plans"
        />
      ) : (
        // The plans couldn't be loaded, or the load is waiting (offline).
        <InlineNotice
          message="We couldn’t load your plans just now."
          onRetry={retry}
          isRetrying={isRetrying}
        />
      )}

      <RecoveryDisclaimer />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  intro: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
    lineHeight: typography.sizes.body * typography.lineHeights.normal,
  },
  // A plan's card: the shared card look, with the switch row and its notes
  // stacked inside
  planCard: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: 0,
  },
  // The action while it can't be used from this device
  actionUnavailable: {
    opacity: 0.5,
  },
  loading: {
    paddingVertical: spacing.xl,
  },
  // A notice with its "Try Again" button right under it
  notice: {
    gap: spacing.md,
  },
  disclaimer: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.caption,
    color: colors.textTertiary,
    textAlign: "center",
    marginTop: spacing.md,
  },
});
