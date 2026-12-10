/**
 * Key Backup - Legacy Made Escrow
 *
 * The user opts in to having Legacy Made store their DEKs (encrypted with AWS KMS).
 * Includes clear disclosure about what this means for privacy.
 *
 * Escrow covers plans one by one:
 * - Turning it on covers every plan the user owns; turning it off removes all.
 * - A plan added after escrow was turned on isn't covered until the user adds
 *   it here ("Add to recovery").
 * - A plan this device can't unlock can't be added from this device.
 */

import { useApi } from "@/api";
import { keyBackupStyles as shared } from "@/components/settings/keyBackupStyles";
import { colors, spacing, typography } from "@/constants/theme";
import { usePlan } from "@/data/PlanProvider";
import {
  useEnableEscrowMutation,
  useRevokeEscrowMutation,
} from "@/hooks/queries/useKeyBackupMutations";
import { useCrypto } from "@/lib/crypto/CryptoProvider";
import { resolveOwnedPlanDEKs } from "@/lib/crypto/planKeys";
import { logger } from "@/lib/logger";
import { formatNameList, getOwnedPlanNames } from "@/lib/planDisplay";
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
  const insets = useSafeAreaInsets();
  const { backupStatus } = useCrypto();
  const { ownedPlans, oldestOwnedPlanId } = usePlan();
  const { userId } = useAuth();
  const { keys, entries, wishes, messages } = useApi();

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
  // Plans the last "turn on" / "add" couldn't reach because their key isn't
  // on this device
  const [notAddedPlanIds, setNotAddedPlanIds] = useState<string[]>([]);
  // Plans whose save failed in the last "turn on" / "add"
  const [failedPlanIds, setFailedPlanIds] = useState<string[]>([]);

  const enableError = enableMutationError?.message ?? null;
  const revokeError = revokeMutationError?.message ?? null;

  /**
   * Put the given plans' keys in escrow, and remember the ones that couldn't
   * be added.
   * @param planIds every owned plan (turn on) or only the uncovered ones (add)
   */
  const enableFor = useCallback(
    async (planIds: string[]) => {
      if (planIds.length === 0 || !userId) return;

      resetEnable();
      setNotAddedPlanIds([]);
      setFailedPlanIds([]);
      try {
        const coverage = await enableEscrow({
          planIds,
          oldestPlanId: oldestOwnedPlanId,
          userId,
        });
        setNotAddedPlanIds(
          coverage.uncoveredPlanIds.filter(
            (planId) => !coverage.failedPlanIds.includes(planId),
          ),
        );
        setFailedPlanIds(coverage.failedPlanIds);
        setIsComplete(true);
      } catch {
        // Error is captured by the mutation's onError + derived `enableError`.
        // With several plans, the usual cause is that none of these plans is
        // unlocked on this device. Say that instead of a generic error.
        if (ownedPlanIds.length <= 1) return;
        try {
          const unlocked = await resolveOwnedPlanDEKs({
            userId,
            planIds,
            oldestPlanId: oldestOwnedPlanId,
            keys,
            content: { entries, wishes, messages },
          });
          if (unlocked.size === 0) {
            resetEnable();
            setNotAddedPlanIds(planIds);
          }
        } catch (checkError) {
          // Keep showing the mutation's error
          logger.error(
            "E2EE: Couldn't check which plans are unlocked on this device",
            checkError,
          );
        }
      }
    },
    [
      userId,
      ownedPlanIds,
      oldestOwnedPlanId,
      keys,
      entries,
      wishes,
      messages,
      enableEscrow,
      resetEnable,
    ],
  );

  const handleEnable = useCallback(
    () => enableFor(ownedPlanIds),
    [enableFor, ownedPlanIds],
  );

  const handleRevoke = useCallback(async () => {
    if (ownedPlanIds.length === 0) return;

    resetRevoke();
    setNotAddedPlanIds([]);
    setFailedPlanIds([]);
    try {
      await revokeEscrow({ planIds: ownedPlanIds });
      setIsComplete(false);
      setIsRevoked(true);
    } catch {
      // Error is captured by the mutation's onError + derived `revokeError`
    }
  }, [ownedPlanIds, revokeEscrow, resetRevoke]);

  // Plans escrow doesn't cover yet (added after it was turned on, or not
  // unlocked on the device that turned it on)
  const uncoveredPlanIds = isComplete
    ? backupStatus.escrow.uncoveredPlanIds
    : [];
  const uncoveredPlanNameList = getOwnedPlanNames(ownedPlans, uncoveredPlanIds);
  const hasUncoveredPlans = uncoveredPlanNameList.length > 0;
  const uncoveredPlanNames = formatNameList(uncoveredPlanNameList);
  const handleAddUncovered = () => enableFor(uncoveredPlanIds);

  const notAddedPlanNames = getOwnedPlanNames(ownedPlans, notAddedPlanIds);
  const notAddedNotice =
    notAddedPlanNames.length === 0
      ? null
      : notAddedPlanNames.length === 1
        ? `${notAddedPlanNames[0]} couldn\u2019t be added because it isn\u2019t available on this device yet. Once it is, you can add it here.`
        : `${formatNameList(notAddedPlanNames)} couldn\u2019t be added because they aren\u2019t available on this device yet. Once they are, you can add them here.`;

  // Plans whose key is here but whose save didn't go through
  const failedPlanNames = getOwnedPlanNames(ownedPlans, failedPlanIds);
  const failedNotice =
    failedPlanNames.length === 0
      ? null
      : `${formatNameList(failedPlanNames)} couldn\u2019t be added just now. Please try again in a moment.`;

  // Errors sit next to the action they came from: with the "Add to recovery"
  // card showing, a failed add is reported under it.
  const addError = hasUncoveredPlans ? (enableError ?? failedNotice) : null;
  const error = hasUncoveredPlans ? revokeError : (enableError ?? revokeError);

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
        actionOnPress: handleRevoke,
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
    <>
      <Stack.Screen options={{ title: "Recovery With Legacy Made" }} />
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

        {hasUncoveredPlans && (
          <Pressable
            style={({ pressed }) => [
              shared.optionCard,
              pressed && shared.optionCardPressed,
            ]}
            onPress={handleAddUncovered}
            disabled={isEnablePending}
            accessibilityRole="button"
            accessibilityLabel="Add to recovery"
          >
            <View style={shared.optionIcon}>
              {isEnablePending ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <Ionicons
                  name="add-circle-outline"
                  size={22}
                  color={colors.primary}
                />
              )}
            </View>
            <View style={shared.optionContent}>
              <Text style={shared.optionTitle}>Add to recovery</Text>
              <Text style={shared.optionDescription}>
                Legacy Made recovery doesn&apos;t cover {uncoveredPlanNames}{" "}
                yet.
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={20}
              color={colors.textTertiary}
              style={shared.chevron}
            />
          </Pressable>
        )}

        {addError && (
          <View style={shared.errorCard}>
            <Ionicons name="alert-circle" size={16} color={colors.error} />
            <Text style={shared.errorText}>{addError}</Text>
          </View>
        )}

        {notAddedNotice && (
          <View style={shared.noticeCard}>
            <Ionicons
              name="information-circle-outline"
              size={20}
              color={colors.primary}
            />
            <Text style={shared.noticeText}>{notAddedNotice}</Text>
          </View>
        )}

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

        <Text style={styles.disclaimer}>
          Your recovery backup is only used if you request help restoring your
          account. Legacy Made will never access your information without your
          permission.
        </Text>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  disclaimer: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.caption,
    color: colors.textTertiary,
    textAlign: "center",
    marginTop: spacing.md,
  },
});
