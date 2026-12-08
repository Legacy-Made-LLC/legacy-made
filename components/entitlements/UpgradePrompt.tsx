/**
 * UpgradePrompt - Bottom sheet modal encouraging upgrade
 *
 * Uses @gorhom/bottom-sheet BottomSheetModal for native-feeling animations
 * that render at the root level via portal.
 * Positive framing (sparkles, not locks) and warm messaging.
 * Easy to dismiss with "Maybe later" option.
 */

import { Ionicons } from "@expo/vector-icons";
import {
  BottomSheetBackdrop,
  BottomSheetModal,
  BottomSheetView,
} from "@gorhom/bottom-sheet";
import * as WebBrowser from "expo-web-browser";
import React, { useCallback, useEffect, useRef } from "react";
import {
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FullWindowOverlay } from "react-native-screens";

import { EXTERNAL_LINKS } from "@/constants/links";
import { borderRadius, colors, spacing, typography } from "@/constants/theme";
import { useOptionalEntitlements } from "@/data/EntitlementsProvider";
import { logger } from "@/lib/logger";
import { paidLimitCopy } from "@/lib/paidLimit";
import { useRevenueCat } from "@/providers/RevenueCatProvider";

interface UpgradePromptProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  message?: string;
  /** Optional callback when upgrade is opened */
  onUpgrade?: () => void;
  /** When true, hides the upgrade button (e.g., for shared plan limits) */
  hideUpgradeAction?: boolean;
  /**
   * RC Targeting placement identifier passed through to the paywall screen.
   * Drives which offering (and therefore which paywall variant) is fetched.
   */
  placement?: string;
  /**
   * Whether the viewer already pays. Read from entitlements when omitted
   * (the global prompt renders outside the provider, so it passes this).
   * A paid viewer gets an info sheet, never the paywall.
   */
  paidPlan?: boolean;
}

export function UpgradePrompt({
  visible,
  onClose,
  title: titleProp = "Unlock More Features",
  message:
    messageProp = "You've made great progress organizing your legacy. Upgrade to continue adding more and unlock additional features.",
  onUpgrade,
  hideUpgradeAction: hideUpgradeActionProp = false,
  placement,
  paidPlan,
}: UpgradePromptProps) {
  const insets = useSafeAreaInsets();
  const entitlements = useOptionalEntitlements();
  const isPaid =
    paidPlan ??
    (entitlements ? !entitlements.isLoading && !entitlements.isFree : false);
  // Shared-plan copy (hideUpgradeAction) already explains the limit; a paid
  // viewer's own limit gets wording about freeing space instead.
  const paidCopy =
    isPaid && !hideUpgradeActionProp && paidPlan === undefined
      ? paidLimitCopy(placement, {
          trustedContactsLimit:
            entitlements?.getQuotaInfo("trusted_contacts")?.limit,
          storageLimitMB: entitlements?.getStorageLimitMB(),
        })
      : null;
  const hideUpgradeAction = hideUpgradeActionProp || isPaid;
  const title = paidCopy?.title ?? titleProp;
  const message = paidCopy?.message ?? messageProp;
  const bottomSheetModalRef = useRef<BottomSheetModal>(null);
  const { presentPaywall, isDisabled: rcDisabled } = useRevenueCat();

  // Latch the visibility transition so the effect only fires once per
  // false → true cycle. Without this, parents that pass inline-arrow
  // callbacks re-render and change callback identities, which would
  // otherwise re-fire the effect and re-push /paywall.
  const handledVisibleRef = useRef(false);

  useEffect(() => {
    if (!visible) {
      handledVisibleRef.current = false;
      bottomSheetModalRef.current?.dismiss();
      return;
    }
    if (handledVisibleRef.current) return;
    handledVisibleRef.current = true;

    // A paid viewer at their own plan's limit: the paywall only sells the
    // plan they have, so explain the limit instead. A native alert, so it
    // shows the same from the root-level prompt and from screens.
    if (isPaid && !hideUpgradeActionProp) {
      Alert.alert(title, message, [{ text: "OK" }]);
      onClose();
      return;
    }

    // For the standard upgrade path (non-shared-plan), skip the intermediary
    // sheet and go straight to the paywall. Only shared-plan viewers —
    // who can't purchase this plan themselves — still see the info sheet.
    if (!hideUpgradeAction) {
      onUpgrade?.();
      if (rcDisabled) {
        WebBrowser.openBrowserAsync(EXTERNAL_LINKS.upgrade).catch((err) => {
          logger.error("UpgradePrompt: openBrowserAsync failed", { err });
        });
      } else {
        presentPaywall(placement);
      }
      onClose();
      return;
    }

    bottomSheetModalRef.current?.present();
  }, [
    visible,
    isPaid,
    hideUpgradeActionProp,
    title,
    message,
    hideUpgradeAction,
    onUpgrade,
    rcDisabled,
    presentPaywall,
    placement,
    onClose,
  ]);

  const handleSheetChanges = useCallback(
    (index: number) => {
      if (index === -1) {
        onClose();
      }
    },
    [onClose],
  );

  const renderBackdrop = useCallback(
    (props: React.ComponentProps<typeof BottomSheetBackdrop>) => (
      <BottomSheetBackdrop
        {...props}
        disappearsOnIndex={-1}
        appearsOnIndex={0}
        opacity={0.4}
      />
    ),
    [],
  );

  const handleUpgrade = async () => {
    onUpgrade?.();
    bottomSheetModalRef.current?.dismiss();
    if (rcDisabled) {
      // RC isn't configured for this build (e.g. missing API key). Fall back
      // to the legacy web upgrade page so the CTA still does something.
      await WebBrowser.openBrowserAsync(EXTERNAL_LINKS.upgrade);
      return;
    }
    presentPaywall(placement);
  };

  const handleDismiss = () => {
    bottomSheetModalRef.current?.dismiss();
  };

  // Use FullWindowOverlay on iOS to render above other modals
  const containerComponent = useCallback(
    ({ children }: { children?: React.ReactNode }) =>
      Platform.OS === "ios" ? (
        <FullWindowOverlay>{children}</FullWindowOverlay>
      ) : (
        <>{children}</>
      ),
    [],
  );

  return (
    <BottomSheetModal
      ref={bottomSheetModalRef}
      enableDynamicSizing
      onChange={handleSheetChanges}
      backdropComponent={renderBackdrop}
      containerComponent={containerComponent}
      enablePanDownToClose
      handleIndicatorStyle={styles.handleIndicator}
      backgroundStyle={styles.sheetBackground}
    >
      <BottomSheetView
        style={[styles.content, { paddingBottom: insets.bottom + spacing.lg }]}
      >
        {/* Sparkles icon - positive framing */}
        <View style={styles.iconContainer}>
          <Ionicons
            name={isPaid ? "information-circle-outline" : "sparkles"}
            size={32}
            color={colors.primary}
          />
        </View>

        {/* Title */}
        <Text style={styles.title}>{title}</Text>

        {/* Message */}
        <Text style={styles.message}>{message}</Text>

        {/* Upgrade button — hidden for shared plan limits */}
        {!hideUpgradeAction && (
          <Pressable
            onPress={handleUpgrade}
            style={({ pressed }) => [
              styles.upgradeButton,
              pressed && styles.upgradeButtonPressed,
            ]}
          >
            <Text style={styles.upgradeButtonText}>Upgrade Your Plan</Text>
          </Pressable>
        )}

        {/* Dismiss option */}
        <Pressable
          onPress={handleDismiss}
          style={({ pressed }) => [
            hideUpgradeAction ? styles.upgradeButton : styles.dismissButton,
            pressed &&
              (hideUpgradeAction
                ? styles.upgradeButtonPressed
                : styles.dismissButtonPressed),
          ]}
        >
          <Text
            style={
              hideUpgradeAction
                ? styles.upgradeButtonText
                : styles.dismissButtonText
            }
          >
            {hideUpgradeAction ? "OK" : "Maybe Later"}
          </Text>
        </Pressable>
      </BottomSheetView>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  handleIndicator: {
    backgroundColor: colors.border,
    width: 36,
  },
  sheetBackground: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: borderRadius.lg,
    borderTopRightRadius: borderRadius.lg,
  },
  content: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
  },
  iconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#E8F0E6", // Soft sage
    justifyContent: "center",
    alignItems: "center",
    alignSelf: "center",
    marginBottom: spacing.lg,
  },
  title: {
    fontFamily: typography.fontFamily.serif,
    fontSize: typography.sizes.displayMedium,
    color: colors.textPrimary,
    textAlign: "center",
    marginBottom: spacing.sm,
  },
  message: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
    textAlign: "center",
    lineHeight: typography.sizes.body * typography.lineHeights.relaxed,
    marginBottom: spacing.xl,
  },
  upgradeButton: {
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primary,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: spacing.md,
  },
  upgradeButtonPressed: {
    backgroundColor: colors.primaryPressed,
  },
  upgradeButtonText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.body,
    color: colors.surface,
  },
  dismissButton: {
    paddingVertical: spacing.md,
    justifyContent: "center",
    alignItems: "center",
  },
  dismissButtonPressed: {
    opacity: 0.7,
  },
  dismissButtonText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
  },
});
