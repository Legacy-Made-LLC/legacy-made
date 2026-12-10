/**
 * Key Backup - Legacy Made Escrow
 *
 * The user opts in to having Legacy Made store their DEKs (encrypted with AWS KMS).
 * Includes clear disclosure about what this means for privacy.
 *
 * Recovery is set plan by plan:
 * - An account with one owned plan sees one on/off for that plan. Turning
 *   it off asks first, as the plan's own switch does.
 * - An account with several owned plans sees one switch per plan (the same
 *   switch as on each plan's page, see PlanRecoverySwitch).
 * - A plan with the switch off is the owner's choice. Nothing here calls it
 *   a gap or asks for it to be added.
 */

import type { Plan } from "@/api/types";
import {
  confirmTurnOffPlanRecovery,
  PlanRecoverySwitch,
} from "@/components/plans/PlanRecoverySwitch";
import { keyBackupStyles as shared } from "@/components/settings/keyBackupStyles";
import { colors, spacing, typography } from "@/constants/theme";
import { usePlan } from "@/data/PlanProvider";
import {
  useEnableEscrowMutation,
  useRevokeEscrowMutation,
} from "@/hooks/queries/useKeyBackupMutations";
import { useCrypto } from "@/lib/crypto/CryptoProvider";
import { getOwnedPlanName } from "@/lib/planDisplay";
import { useAuth } from "@clerk/expo";
import { Ionicons } from "@expo/vector-icons";
import { Stack } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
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
      ) : (
        <OnePlanRecovery />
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
 * Several owned plans: a short intro, then one switch per plan.
 * @param ownedPlans every plan the user owns, in the Plans tab's order
 */
function SeveralPlansRecovery({ ownedPlans }: { ownedPlans: Plan[] }) {
  const insets = useSafeAreaInsets();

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

      {plansInOrder.map((plan) => (
        <View key={plan.id} style={[shared.statusBanner, styles.planCard]}>
          <PlanRecoverySwitch plan={plan} title={getOwnedPlanName(plan)} />
        </View>
      ))}

      <RecoveryDisclaimer />
    </ScrollView>
  );
}

/** One owned plan: a single on/off for it. */
function OnePlanRecovery() {
  const insets = useSafeAreaInsets();
  const { backupStatus } = useCrypto();
  const { ownedPlans, oldestOwnedPlanId } = usePlan();
  const { userId } = useAuth();

  const ownedPlanIds = useMemo(
    () => ownedPlans.map((plan) => plan.id),
    [ownedPlans],
  );

  // Only the stable parts of each mutation are used in callbacks.
  const {
    mutateAsync: enableEscrow,
    reset: resetEnable,
    isPending: isEnablePending,
    error: enableMutationError,
  } = useEnableEscrowMutation();
  const {
    mutateAsync: revokeEscrow,
    reset: resetRevoke,
    isPending: isRevokePending,
    error: revokeMutationError,
  } = useRevokeEscrowMutation();

  const [isRevoked, setIsRevoked] = useState(false);
  const [isComplete, setIsComplete] = useState(backupStatus.escrow.configured);

  const error =
    enableMutationError?.message ?? revokeMutationError?.message ?? null;

  const handleEnable = useCallback(async () => {
    if (ownedPlanIds.length === 0 || !userId) return;

    resetEnable();
    try {
      await enableEscrow({
        planIds: ownedPlanIds,
        oldestPlanId: oldestOwnedPlanId,
        userId,
      });
      setIsComplete(true);
    } catch {
      // Error is captured by the mutation's onError + derived `error`
    }
  }, [userId, ownedPlanIds, oldestOwnedPlanId, enableEscrow, resetEnable]);

  const handleRevoke = useCallback(async () => {
    if (ownedPlanIds.length === 0) return;

    resetRevoke();
    try {
      await revokeEscrow({ planIds: ownedPlanIds });
      setIsComplete(false);
      setIsRevoked(true);
    } catch {
      // Error is captured by the mutation's onError + derived `error`
    }
  }, [ownedPlanIds, revokeEscrow, resetRevoke]);

  // Turning off asks first, with the same question as the plan's own switch
  // (see PlanRecoverySwitch): it removes a way back into the plan.
  const onlyPlan = ownedPlans.length === 1 ? ownedPlans[0] : null;
  const confirmRevoke = useCallback(() => {
    if (!onlyPlan) return;
    confirmTurnOffPlanRecovery(onlyPlan, handleRevoke);
  }, [onlyPlan, handleRevoke]);

  // Derive content for the shared layout based on current state
  const formatDate = (date: string) =>
    new Date(date).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });

  const stateConfig = isComplete
    ? {
        bannerIcon: "checkmark-circle" as const,
        bannerIconColor: colors.success,
        bannerTitle: "Legacy Made recovery is turned on",
        bannerDate: backupStatus.escrow.createdAt
          ? `Turned on ${formatDate(backupStatus.escrow.createdAt)}`
          : null,
        prompt: "Changed your mind about Legacy Made storing your key?",
        actionIcon: "close-circle-outline" as const,
        actionIconColor: colors.error,
        actionTitle: "Turn off Legacy Made Recovery",
        actionDescription:
          "Legacy Made will no longer store a copy of your key. You\u2019ll need another recovery method if you lose your device.",
        actionOnPress: confirmRevoke,
        actionPending: isRevokePending,
      }
    : {
        bannerIcon: "close-circle" as const,
        bannerIconColor: colors.textTertiary,
        bannerTitle: isRevoked
          ? "Legacy Made recovery is turned off"
          : "Legacy Made recovery is off",
        bannerDate: backupStatus.escrow.removedAt
          ? `Turned off ${formatDate(backupStatus.escrow.removedAt)}`
          : null,
        prompt: isRevoked
          ? "Legacy Made no longer stores a recovery backup. If you lose access to your device, you\u2019ll need another recovery method to get back in."
          : "Legacy Made can securely store a protected recovery backup.",
        actionIcon: "checkmark-circle-outline" as const,
        actionIconColor: colors.primary,
        actionTitle: "Turn On Recovery",
        actionDescription:
          "Legacy Made stores a protected recovery backup used only if you request help restoring your account.",
        actionOnPress: isRevoked
          ? () => {
              setIsRevoked(false);
              handleEnable();
            }
          : handleEnable,
        actionPending: isEnablePending,
      };

  return (
    <ScrollView
      style={shared.container}
      contentContainerStyle={[
        shared.content,
        { paddingBottom: insets.bottom + spacing.xl },
      ]}
    >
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

      {error && (
        <View style={shared.errorCard}>
          <Ionicons name="alert-circle" size={16} color={colors.error} />
          <Text style={shared.errorText}>{error}</Text>
        </View>
      )}

      <Pressable
        style={({ pressed }) => [
          shared.optionCard,
          pressed && shared.optionCardPressed,
        ]}
        onPress={stateConfig.actionOnPress}
        disabled={stateConfig.actionPending}
      >
        <View style={shared.optionIcon}>
          {stateConfig.actionPending ? (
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
  disclaimer: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.caption,
    color: colors.textTertiary,
    textAlign: "center",
    marginTop: spacing.md,
  },
});
