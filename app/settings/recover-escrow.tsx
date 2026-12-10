/**
 * Escrow Recovery Screen
 *
 * Restores encryption keys from Legacy Made's server-side escrow backup.
 * The server decrypts the DEK via AWS KMS and returns it over TLS.
 *
 * Legacy Made recovery is set plan by plan, so with several owned plans
 * this restores the plans that have it turned on. The wording for such an
 * account doesn't promise that every plan comes back, and afterward the
 * screen names the plans that were restored and the ones that weren't (see
 * describePlanRestore).
 */

import { colors, spacing, typography } from "@/constants/theme";
import { usePlan } from "@/data/PlanProvider";
import type { EscrowRecoveryResult } from "@/hooks/queries/useCryptoQueries";
import { useShowTab } from "@/hooks/usePlanSwitching";
import { useCrypto } from "@/lib/crypto/CryptoProvider";
import { describePlanRestore } from "@/lib/escrowPlans";
import { logger } from "@/lib/logger";
import { Ionicons } from "@expo/vector-icons";
import { Stack } from "expo-router";
import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * Shown when the restore brought nothing back. The cause isn't known here
 * (no backup, or a request that failed), so the words hold for both.
 */
const NOTHING_RESTORED_MESSAGE =
  "We couldn\u2019t restore your access just now. Legacy Made recovery may not be turned on for your account, or the connection may have dropped. Please try again.";

/** Shown when the person's plans couldn't be loaded, so nothing was tried. */
const PLANS_NOT_LOADED_MESSAGE =
  "We couldn\u2019t load your plans just now. Please check your connection and try again.";

/** Shown when the plans loaded on this try, so the next one can restore. */
const PLANS_JUST_LOADED_MESSAGE =
  "Your plans have loaded now. Please try again.";

export default function RecoverEscrowScreen() {
  const insets = useSafeAreaInsets();
  // Leaves one copy of the app whether or not it is under this screen
  // (the recovery prompt replaces it; My Devices opens over it).
  const showTab = useShowTab();
  const { recoverFromEscrow, completeRecovery } = useCrypto();
  const { ownedPlans, hasLoadedOwnedPlans, refetch: refetchPlans } = usePlan();
  // An account with one plan reads exactly as it did before.
  const hasSeveralPlans = ownedPlans.length > 1;

  const [isRecovering, setIsRecovering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What the restore did; null until it has run
  const [restoreResult, setRestoreResult] =
    useState<EscrowRecoveryResult | null>(null);

  const handleRecover = useCallback(async () => {
    setIsRecovering(true);
    setError(null);
    setRestoreResult(null);

    try {
      // Without the plan list there is nothing to ask a backup for. Read
      // it again, so the next try can work. (This call can't go on by
      // itself: the restore still holds the empty list it was built with.)
      if (!hasLoadedOwnedPlans) {
        const plansLoaded = await refetchPlans();
        setError(
          plansLoaded ? PLANS_JUST_LOADED_MESSAGE : PLANS_NOT_LOADED_MESSAGE,
        );
        return;
      }

      const result = await recoverFromEscrow();
      if (result) {
        await completeRecovery();
        setRestoreResult(result);
      } else {
        setError(NOTHING_RESTORED_MESSAGE);
      }
    } catch (err) {
      logger.error("E2EE: Restoring from escrow failed on the screen", err);
      setError(
        err instanceof Error
          ? err.message
          : "An unexpected error occurred during recovery.",
      );
    } finally {
      setIsRecovering(false);
    }
  }, [recoverFromEscrow, completeRecovery, hasLoadedOwnedPlans, refetchPlans]);

  // What the restore did, plan by plan: one plan failing while another
  // comes back must not read as "everything is restored".
  const restoreSummary = restoreResult
    ? describePlanRestore(
        ownedPlans,
        restoreResult.restoredPlanIds,
        restoreResult.keptOwnKeyPlanIds,
      )
    : null;
  // A restore that brought back none of the plans listed here didn't work,
  // so the screen stays on the form and says so.
  const shownError =
    error ??
    (restoreResult && !restoreSummary ? NOTHING_RESTORED_MESSAGE : null);

  return (
    <>
      <Stack.Screen options={{ title: "Recover from Backup" }} />
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.xl },
        ]}
      >
        {restoreSummary ? (
          <View style={styles.successContainer}>
            <View style={styles.successIcon}>
              <Ionicons
                name="checkmark-circle"
                size={64}
                color={colors.success}
              />
            </View>
            <Text style={styles.successTitle}>{restoreSummary.title}</Text>
            <Text style={styles.successDescription}>
              {restoreSummary.restored}
            </Text>
            {restoreSummary.notRestored ? (
              <Text style={styles.successDescription}>
                {restoreSummary.notRestored}
              </Text>
            ) : null}
            {restoreSummary.backupMismatch ? (
              <Text style={styles.successDescription}>
                {restoreSummary.backupMismatch}
              </Text>
            ) : null}
            <Pressable
              style={styles.doneButton}
              onPress={() => showTab("/(app)/(tabs)/home")}
            >
              <Text style={styles.doneButtonText}>Continue</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <Text style={styles.heading}>Restore your access</Text>
            <Text style={styles.body}>
              {hasSeveralPlans
                ? "Legacy Made stored a protected recovery backup for the plans you turned it on for. We can use it to restore those plans on this device."
                : "Legacy Made stored a protected recovery backup for your account. We can use it to restore access on this device."}
            </Text>

            <View style={styles.infoCard}>
              <Ionicons
                name="shield-checkmark-outline"
                size={20}
                color={colors.primary}
              />
              <Text style={styles.infoText}>
                Your recovery backup is only used if you request help restoring
                your account. Legacy Made will never access your information
                without your permission.
              </Text>
            </View>

            {shownError && (
              <View style={styles.errorCard}>
                <Ionicons name="alert-circle" size={16} color={colors.error} />
                <Text style={styles.errorText}>{shownError}</Text>
              </View>
            )}

            <Pressable
              style={[
                styles.recoverButton,
                isRecovering && styles.recoverButtonDisabled,
              ]}
              onPress={handleRecover}
              disabled={isRecovering}
            >
              {isRecovering ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.recoverButtonText}>Restore Access</Text>
              )}
            </Pressable>
          </>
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
    fontFamily: "LibreBaskerville_600SemiBold",
    fontSize: typography.sizes.displayMedium,
    color: colors.textPrimary,
  },
  body: {
    fontFamily: "DMSans_400Regular",
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
    lineHeight: typography.sizes.body * typography.lineHeights.relaxed,
  },
  infoCard: {
    flexDirection: "row",
    gap: spacing.sm,
    backgroundColor: `${colors.primary}10`,
    borderRadius: 12,
    padding: spacing.md,
    alignItems: "flex-start",
  },
  infoText: {
    flex: 1,
    fontFamily: "DMSans_400Regular",
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.relaxed,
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
    fontFamily: "DMSans_400Regular",
    fontSize: typography.sizes.bodySmall,
    color: colors.error,
  },
  recoverButton: {
    backgroundColor: colors.primary,
    borderRadius: 25,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    marginTop: spacing.sm,
  },
  recoverButtonDisabled: {
    opacity: 0.7,
  },
  recoverButtonText: {
    fontFamily: "DMSans_600SemiBold",
    fontSize: typography.sizes.body,
    color: "#FFFFFF",
  },
  successContainer: {
    alignItems: "center",
    paddingTop: spacing.xxl,
    gap: spacing.md,
  },
  successIcon: {
    marginBottom: spacing.sm,
  },
  successTitle: {
    fontFamily: "LibreBaskerville_600SemiBold",
    fontSize: typography.sizes.displayMedium,
    color: colors.textPrimary,
    textAlign: "center",
  },
  successDescription: {
    fontFamily: "DMSans_400Regular",
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
    textAlign: "center",
    lineHeight: typography.sizes.body * typography.lineHeights.relaxed,
    paddingHorizontal: spacing.lg,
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
    fontFamily: "DMSans_600SemiBold",
    fontSize: typography.sizes.body,
    color: "#FFFFFF",
  },
});
