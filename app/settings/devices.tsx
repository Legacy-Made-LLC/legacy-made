/**
 * Device Management Screen
 *
 * Lists all registered devices (active + deactivated).
 * Allows users to report a device as lost (deactivate its key).
 * On a device whose own key was deactivated, offers the way to set it up
 * again: the recovery choices, where a new key is registered.
 */

import { useApi } from "@/api";
import type { UserKeyRecord } from "@/api/keys";
import { colors, spacing, typography } from "@/constants/theme";
import { usePlan } from "@/data/PlanProvider";
import { getKeyVersion } from "@/lib/crypto/keys";
import { logger } from "@/lib/logger";
import { queryKeys } from "@/lib/queryKeys";
import {
  isAlreadyReportedLost,
  REPORT_LOST_CONFIRMATION,
  reportLostErrorMessage,
} from "@/lib/reportLost";
import { useAuth } from "@clerk/expo";
import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export default function DevicesScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { ownedPlans } = usePlan();
  const { keys } = useApi();
  const { userId } = useAuth();
  const queryClient = useQueryClient();

  // Fetch all keys including inactive
  const {
    data: deviceKeys,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: queryKeys.crypto.deviceKeys(userId!),
    queryFn: () => keys.getMyKeys(),
    enabled: !!userId,
  });

  // Fetch local keyVersion to identify current device
  const { data: localKeyVersion } = useQuery({
    queryKey: queryKeys.crypto.keyVersion(userId!),
    queryFn: () => getKeyVersion(userId!),
    enabled: !!userId,
    staleTime: Infinity,
  });

  // Only ever sent from the confirmation below, which tells the person
  // their other devices are signed out: that is what `signOutOtherDevices`
  // says they agreed to.
  const deactivateMutation = useMutation({
    mutationFn: (keyVersion: number) =>
      keys.deactivateKey(keyVersion, { signOutOtherDevices: true }),
    // No automatic second try. If the first one went through and only its
    // answer was lost, a second would be refused and read as a failure.
    retry: false,
    onSettled: () => {
      // Refresh device list and server keys cache, after a failure too: the
      // report may have gone through even when its answer didn't arrive.
      refetch();
      if (userId) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.crypto.serverKeys(userId),
        });
      }
    },
    onError: (error) => {
      const isAlreadyReported = isAlreadyReportedLost(error);
      if (!isAlreadyReported) {
        logger.error("Failed to report a device lost", error);
      }
      Alert.alert(
        isAlreadyReported ? "Already reported" : "Not reported yet",
        reportLostErrorMessage(error),
      );
    },
  });

  const handleDeactivate = (device: UserKeyRecord) => {
    Alert.alert(
      REPORT_LOST_CONFIRMATION.title,
      REPORT_LOST_CONFIRMATION.message,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: REPORT_LOST_CONFIRMATION.confirmLabel,
          style: "destructive",
          onPress: () => deactivateMutation.mutate(device.keyVersion),
        },
      ],
    );
  };

  // This device's own key, when the server has deactivated it. The device
  // still opens the plans it holds, but it can't add one (see
  // DeviceKeyRevokedError) until the person sets it up again.
  const isThisDeviceDeactivated = (deviceKeys ?? []).some(
    (device) => device.keyVersion === localKeyVersion && !device.isActive,
  );

  // Sort: active first, then by createdAt descending
  const sortedDevices = [...(deviceKeys ?? [])].sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return (
      date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }) +
      " at " +
      date.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
      })
    );
  };

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + spacing.xl },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.description}>
        These are the devices linked to your account. Each device has its own
        encryption key.
      </Text>

      {/* Never done for the person: a deactivated device registers a new key
          only inside a recovery or linking flow they start from here. */}
      {isThisDeviceDeactivated && (
        <View style={styles.deactivatedCard}>
          <Text style={styles.deactivatedText}>
            This device was deactivated, so it can’t add a plan. You can set it
            up again here.
          </Text>
          <Pressable
            onPress={() =>
              router.push("/settings/recovery?reason=deactivated" as never)
            }
            style={({ pressed }) => [
              styles.setUpAgainButton,
              pressed && styles.reportLostButtonPressed,
            ]}
            accessibilityRole="button"
          >
            <Text style={styles.setUpAgainText}>Set Up This Device Again</Text>
          </Pressable>
        </View>
      )}

      {/* Linking moves the keys of plans the account owns, so it is only
          offered once there is one. */}
      {ownedPlans.length > 0 && (
        <Pressable
          onPress={() => router.push("/settings/device-linking" as never)}
          style={({ pressed }) => [
            styles.linkDeviceButton,
            pressed && styles.linkDeviceButtonPressed,
          ]}
        >
          <Ionicons name="link-outline" size={20} color={colors.primary} />
          <Text style={styles.linkDeviceText}>Link a New Device</Text>
          <Ionicons
            name="chevron-forward"
            size={20}
            color={colors.textTertiary}
          />
        </Pressable>
      )}

      {sortedDevices.length === 0 && (
        <View style={styles.emptyState}>
          <Ionicons
            name="phone-portrait-outline"
            size={40}
            color={colors.textTertiary}
          />
          <Text style={styles.emptyText}>No devices registered</Text>
        </View>
      )}

      {sortedDevices.map((device) => {
        const isCurrentDevice = device.keyVersion === localKeyVersion;
        const isActive = device.isActive;
        const isRecoveryKey = device.keyType === "recovery";

        return (
          <View
            key={device.id}
            style={[
              styles.deviceCard,
              !isActive && styles.deviceCardInactive,
              isCurrentDevice && styles.deviceCardCurrent,
            ]}
          >
            <View style={styles.deviceIcon}>
              <Ionicons
                name={isRecoveryKey ? "key-outline" : "phone-portrait-outline"}
                size={24}
                color={isActive ? colors.textPrimary : colors.textTertiary}
              />
            </View>
            <View style={styles.deviceInfo}>
              <Text
                style={[
                  styles.deviceLabel,
                  !isActive && styles.deviceLabelInactive,
                ]}
                numberOfLines={1}
              >
                {device.deviceLabel || `Device ${device.keyVersion}`}
              </Text>
              <View style={styles.deviceMeta}>
                {isCurrentDevice && (
                  <Text style={styles.currentBadge}>This device</Text>
                )}
                {isRecoveryKey && (
                  <Text style={styles.recoveryBadge}>Recovery key</Text>
                )}
                {isActive ? (
                  <Text style={styles.activeBadge}>Active</Text>
                ) : (
                  <Text style={styles.deactivatedBadge}>Deactivated</Text>
                )}
              </View>
              <Text style={styles.deviceDate}>
                {isActive
                  ? `Registered ${formatDate(device.createdAt)}`
                  : `Deactivated ${device.deactivatedAt ? formatDate(device.deactivatedAt) : formatDate(device.updatedAt)}`}
              </Text>
            </View>
            {isActive && !isCurrentDevice && !isRecoveryKey && (
              <Pressable
                onPress={() => handleDeactivate(device)}
                disabled={deactivateMutation.isPending}
                style={({ pressed }) => [
                  styles.reportLostButton,
                  pressed && styles.reportLostButtonPressed,
                ]}
              >
                <Text style={styles.reportLostText}>
                  {deactivateMutation.isPending ? "..." : "Report Lost"}
                </Text>
              </Pressable>
            )}
          </View>
        );
      })}

      <View style={styles.infoCard}>
        <Ionicons
          name="information-circle-outline"
          size={18}
          color={colors.textSecondary}
        />
        <Text style={styles.infoText}>
          Reporting a device lost signs it out and removes its access to your
          plans and to plans shared with you. Your other devices are signed out
          too. They keep their access and only need to sign in again.
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: colors.background,
  },
  description: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
    lineHeight: typography.sizes.body * typography.lineHeights.relaxed,
    marginBottom: spacing.sm,
  },
  emptyState: {
    alignItems: "center",
    paddingVertical: spacing.xxl,
    gap: spacing.md,
  },
  emptyText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textTertiary,
  },
  deviceCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  deviceCardInactive: {
    opacity: 0.6,
    backgroundColor: colors.surfaceSecondary,
  },
  deviceCardCurrent: {
    borderColor: colors.primary,
  },
  deviceIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surfaceSecondary,
    justifyContent: "center",
    alignItems: "center",
    marginRight: spacing.md,
  },
  deviceInfo: {
    flex: 1,
  },
  deviceLabel: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.body,
    color: colors.textPrimary,
  },
  deviceLabelInactive: {
    color: colors.textSecondary,
  },
  deviceMeta: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: 2,
  },
  currentBadge: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.caption,
    color: colors.primary,
  },
  recoveryBadge: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.caption,
    color: colors.warning,
  },
  activeBadge: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.caption,
    color: colors.success,
  },
  deactivatedBadge: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.caption,
    color: colors.textTertiary,
  },
  deviceDate: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.caption,
    color: colors.textTertiary,
    marginTop: 2,
  },
  reportLostButton: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.error,
    borderRadius: 20,
  },
  reportLostButtonPressed: {
    opacity: 0.7,
  },
  reportLostText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.caption,
    color: colors.error,
  },
  linkDeviceButton: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
  },
  linkDeviceButtonPressed: {
    backgroundColor: colors.surfaceSecondary,
  },
  linkDeviceText: {
    flex: 1,
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.body,
    color: colors.primary,
  },
  deactivatedCard: {
    gap: spacing.xs,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: 12,
    padding: spacing.md,
  },
  deactivatedText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.relaxed,
  },
  setUpAgainButton: {
    minHeight: 44,
    justifyContent: "center",
  },
  setUpAgainText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.body,
    color: colors.primary,
  },
  infoCard: {
    flexDirection: "row",
    gap: spacing.sm,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: 12,
    padding: spacing.md,
    marginTop: spacing.sm,
  },
  infoText: {
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.relaxed,
  },
});
