/**
 * InviteFamilyPrompt - Gentle follow-up after adding a plan for someone
 *
 * Once the new plan is open, a sheet asks who else should be able to see it
 * and offers to add a trusted contact. "Not now" (or swiping it away) closes
 * it for good; nothing nags later.
 *
 * Lives in the tabs layout so it is there whichever tab the switch lands on.
 */

import { Ionicons } from "@expo/vector-icons";
import {
  BottomSheetBackdrop,
  BottomSheetModal,
  BottomSheetView,
} from "@gorhom/bottom-sheet";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FullWindowOverlay } from "react-native-screens";

import { Button } from "@/components/ui/Button";
import { borderRadius, colors, spacing, typography } from "@/constants/theme";
import { useEntitlements } from "@/data/EntitlementsProvider";
import { usePlan } from "@/data/PlanProvider";
import { useUpgradePrompt } from "@/data/UpgradePromptContext";
import { useInviteFamilyPrompt } from "@/hooks/useInviteFamilyPrompt";
import { getStewardSubjectName, possessive } from "@/lib/planDisplay";

/**
 * How long to wait after the new plan is open before the sheet comes up, in
 * milliseconds. Longer than the plan-switch cross-fade, so the sheet rises
 * over a settled Home screen.
 */
const PRESENT_DELAY_MS = 1600;

export function InviteFamilyPrompt() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const sheetRef = useRef<BottomSheetModal>(null);
  const { ownedPlans, activeOwnedPlanId, isViewingSharedPlan } = usePlan();
  const { canCreate } = useEntitlements();
  const { showUpgradePrompt } = useUpgradePrompt();
  const { pendingPlanId, clearInvitePrompt } = useInviteFamilyPrompt();

  const pendingPlan =
    ownedPlans.find((plan) => plan.id === pendingPlanId) ?? null;
  // Only ask while the new plan is the one on screen.
  const shouldShow =
    pendingPlan !== null &&
    pendingPlan.id === activeOwnedPlanId &&
    !isViewingSharedPlan;

  useEffect(() => {
    if (!shouldShow) {
      sheetRef.current?.dismiss();
      return;
    }
    const timer = setTimeout(
      () => sheetRef.current?.present(),
      PRESENT_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [shouldShow]);

  const handleInvite = () => {
    clearInvitePrompt();
    // Same rule as the Add Trusted Contact button on plan detail.
    if (!canCreate("trusted_contacts")) {
      showUpgradePrompt({ placement: "trusted_limit_reached" });
      return;
    }
    router.push("/family/contacts/new");
  };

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

  const containerComponent = useCallback(
    ({ children }: { children?: React.ReactNode }) =>
      Platform.OS === "ios" ? (
        <FullWindowOverlay>{children}</FullWindowOverlay>
      ) : (
        <>{children}</>
      ),
    [],
  );

  const subjectName = pendingPlan ? getStewardSubjectName(pendingPlan) : null;
  const title = subjectName
    ? `Who else should be able to see ${possessive(subjectName)} plan?`
    : "Who else should be able to see this plan?";

  return (
    <BottomSheetModal
      ref={sheetRef}
      enableDynamicSizing
      onDismiss={clearInvitePrompt}
      backdropComponent={renderBackdrop}
      containerComponent={containerComponent}
      enablePanDownToClose
      handleIndicatorStyle={styles.handleIndicator}
      backgroundStyle={styles.sheetBackground}
    >
      <BottomSheetView
        style={[styles.content, { paddingBottom: insets.bottom + spacing.lg }]}
      >
        <View style={styles.iconContainer}>
          <Ionicons
            name="people-outline"
            size={32}
            color={colors.featureFamily}
          />
        </View>

        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        <Text style={styles.body}>
          You can invite family, or anyone you trust, to see it. There’s no
          rush. You can do this whenever it feels right.
        </Text>

        <Button title="Invite someone" onPress={handleInvite} />
        <Pressable
          onPress={clearInvitePrompt}
          style={({ pressed }) => [
            styles.dismissButton,
            pressed && styles.dismissButtonPressed,
          ]}
          accessibilityRole="button"
        >
          <Text style={styles.dismissButtonText}>Not now</Text>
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
    backgroundColor: colors.featureFamilyTint,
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
    lineHeight: typography.sizes.displayMedium * 1.3,
    marginBottom: spacing.sm,
  },
  body: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
    textAlign: "center",
    lineHeight: typography.sizes.body * typography.lineHeights.relaxed,
    marginBottom: spacing.xl,
  },
  dismissButton: {
    minHeight: 44,
    paddingVertical: spacing.md,
    justifyContent: "center",
    alignItems: "center",
    marginTop: spacing.xs,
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
