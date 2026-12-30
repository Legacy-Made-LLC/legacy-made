/**
 * Key Backup Hub - Choose a backup method for your encryption key
 *
 * Presents two options: Legacy Made escrow or recovery document.
 * The user can configure one or more methods.
 */

import { EncryptionBadge } from "@/components/ui/EncryptionBadge";
import Loader from "@/components/ui/Loader";
import { keyBackupStyles as shared } from "@/components/settings/keyBackupStyles";
import { colors, spacing, typography } from "@/constants/theme";
import { usePlan } from "@/data/PlanProvider";
import { useCrypto } from "@/lib/crypto/CryptoProvider";
import { describeEscrowCoverage } from "@/lib/escrowPlans";
import { getOwnedPlanNames } from "@/lib/planDisplay";
import { Ionicons } from "@expo/vector-icons";
import { Redirect, Stack, useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export default function KeyBackupScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { backupStatus, needsRecovery, isReady } = useCrypto();
  const { ownedPlans } = usePlan();

  // A deep link can open this screen without passing the app's recovery check.
  // Until the key loads, recovery status and backup status aren't known yet.
  if (needsRecovery) {
    return <Redirect href="/settings/recovery" />;
  }
  if (!isReady) {
    return <Loader />;
  }

  /**
   * A short line for a recovery document that doesn't open every owned plan
   * yet. (Legacy Made recovery has no such line: a plan with its switch off
   * is a choice, not a gap.)
   * @param uncoveredPlanIds owned plans the document doesn't open
   * @returns null when the document opens every plan
   */
  const coverageGapText = (uncoveredPlanIds: string[]): string | null => {
    const names = getOwnedPlanNames(ownedPlans, uncoveredPlanIds);
    if (names.length === 0) return null;
    return names.length === 1
      ? `Doesn\u2019t cover ${names[0]} yet`
      : `Doesn\u2019t cover ${names.length} plans yet`;
  };

  const hasAnyRecoveryMethod =
    backupStatus.escrow.configured || backupStatus.recoveryPhrase.configured;

  // With several owned plans, Legacy Made recovery is set plan by plan, so
  // its card says how many plans it is on for instead of a single date.
  // With one plan the card reads as it always has.
  const escrowPlans = backupStatus.escrow.plans;
  const escrowCoverage =
    escrowPlans.length > 1 ? describeEscrowCoverage(escrowPlans) : null;

  const options = [
    {
      id: "escrow" as const,
      icon: "cloud" as const,
      title: backupStatus.escrow.configured
        ? "Legacy Made Recovery is on"
        : "Let Legacy Made handle recovery for me",
      description: backupStatus.escrow.configured
        ? "Legacy Made is safeguarding a backup so we can help restore access if you lose your device."
        : "Legacy Made safeguards a backup of your key so we can help restore access if you lose your device.",
      isConfigured: backupStatus.escrow.configured,
      createdAt: backupStatus.escrow.createdAt,
      removedAt: backupStatus.escrow.removedAt,
      coverage: escrowCoverage,
      coverageGap: null,
      route: "/settings/key-backup-escrow",
      configuredText: "Turned on",
      removedText: "Turned off",
    },
    {
      id: "phrase" as const,
      icon: "cloud-offline" as const,
      title: backupStatus.recoveryPhrase.configured
        ? "Recovery document is set up"
        : "I want to handle recovery myself",
      description: backupStatus.recoveryPhrase.configured
        ? "Your recovery document is saved. Only you can restore access to your account."
        : "Create a recovery document that you keep somewhere safe. Only you can restore access to your account.",
      isConfigured: backupStatus.recoveryPhrase.configured,
      createdAt: backupStatus.recoveryPhrase.createdAt,
      removedAt: backupStatus.recoveryPhrase.removedAt,
      coverage: null,
      coverageGap: coverageGapText(
        backupStatus.recoveryPhrase.uncoveredPlanIds,
      ),
      route: "/settings/key-backup-offline-document",
      configuredText: "Set up",
      removedText: "Removed",
    },
  ];

  return (
    <>
      <Stack.Screen
        options={{
          title: hasAnyRecoveryMethod
            ? "Your Recovery Methods"
            : "Choose Recovery Method",
        }}
      />
      <ScrollView
        style={shared.container}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.xl },
        ]}
      >
        <View style={styles.infoCard}>
          <Ionicons
            name="information-circle-outline"
            size={20}
            color={colors.primary}
          />
          <Text style={styles.infoText}>
            If you ever lose your phone, you&apos;ll need a recovery method to
            restore access to your account.
          </Text>
        </View>

        {options.map((option) => (
          <Pressable
            key={option.id}
            style={({ pressed }) => [
              styles.optionCard,
              pressed && shared.optionCardPressed,
            ]}
            onPress={() => router.push(option.route as never)}
            accessibilityRole="button"
            accessibilityLabel={option.title}
          >
            <View style={styles.optionIcon}>
              <Ionicons
                name={
                  option.isConfigured ? option.icon : `${option.icon}-outline`
                }
                size={22}
                color={option.isConfigured ? colors.success : colors.primary}
              />
            </View>
            <View style={shared.optionContent}>
              <View style={styles.optionHeader}>
                <Text style={shared.optionTitle}>{option.title}</Text>
                <Text style={shared.optionDescription}>
                  {option.description}
                </Text>
              </View>
              {option.coverage && (
                <View style={styles.statusContainer}>
                  <Ionicons
                    name={
                      option.isConfigured ? "checkmark-circle" : "close-circle"
                    }
                    size={16}
                    color={
                      option.isConfigured ? colors.success : colors.textTertiary
                    }
                  />
                  <Text
                    style={
                      option.isConfigured
                        ? styles.configuredText
                        : styles.removedText
                    }
                  >
                    {option.coverage}
                  </Text>
                </View>
              )}
              {!option.coverage && option.isConfigured && (
                <View style={styles.statusContainer}>
                  <Ionicons
                    name="checkmark-circle"
                    size={16}
                    color={colors.success}
                  />
                  <Text style={styles.configuredText}>
                    {option.configuredText}
                    {option.createdAt
                      ? ` ${new Date(option.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`
                      : ""}
                  </Text>
                </View>
              )}
              {option.isConfigured && option.coverageGap && (
                <View style={[styles.statusContainer, styles.coverageGap]}>
                  <Ionicons
                    name="information-circle-outline"
                    size={16}
                    color={colors.textSecondary}
                  />
                  <Text style={styles.coverageGapText}>
                    {option.coverageGap}
                  </Text>
                </View>
              )}
              {!option.coverage && !option.isConfigured && option.removedAt && (
                <View style={styles.statusContainer}>
                  <Ionicons
                    name="close-circle"
                    size={16}
                    color={colors.textTertiary}
                  />
                  <Text style={styles.removedText}>
                    {option.removedText}{" "}
                    {new Date(option.removedAt).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </Text>
                </View>
              )}
            </View>
            <Ionicons
              name="chevron-forward"
              size={20}
              color={colors.textTertiary}
              style={shared.chevron}
            />
          </Pressable>
        ))}

        <Text style={styles.footer}>
          You can always change or add recovery methods later.
        </Text>

        <EncryptionBadge />

        <Pressable
          style={({ pressed }) => [
            styles.homeButton,
            pressed && styles.homeButtonPressed,
          ]}
          onPress={() => router.replace("/")}
          accessibilityRole="button"
          accessibilityLabel="Go back to home"
        >
          <Ionicons name="home-outline" size={18} color={colors.primary} />
          <Text style={styles.homeButtonText}>Back to Home</Text>
        </Pressable>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  infoCard: {
    flexDirection: "row",
    gap: spacing.sm,
    backgroundColor: `${colors.primary}08`,
    borderRadius: 12,
    padding: spacing.md,
    alignItems: "flex-start",
  },
  infoText: {
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.relaxed,
  },
  optionCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: spacing.lg,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  optionIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: `${colors.primary}10`,
    alignItems: "center",
    justifyContent: "center",
    marginRight: spacing.md,
  },
  optionHeader: {
    marginBottom: spacing.sm,
  },
  statusContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  configuredText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.caption,
    color: colors.success,
  },
  removedText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.caption,
    color: colors.textTertiary,
  },
  coverageGap: {
    marginTop: spacing.xs,
  },
  coverageGapText: {
    flex: 1,
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.caption,
    color: colors.textSecondary,
  },
  footer: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.caption,
    color: colors.textTertiary,
    textAlign: "center",
    marginTop: spacing.md,
  },
  homeButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingVertical: 14,
    marginTop: spacing.md,
    backgroundColor: `${colors.primary}10`,
    borderRadius: 25,
    borderWidth: 1,
    borderColor: `${colors.primary}25`,
  },
  homeButtonPressed: {
    opacity: 0.7,
    backgroundColor: `${colors.primary}18`,
  },
  homeButtonText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.body,
    color: colors.primary,
  },
});
