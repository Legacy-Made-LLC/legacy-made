import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PlanSwitcher } from "@/components/plans/PlanSwitcher";
import { colors, spacing, typography } from "@/constants/theme";
import { usePlanList } from "@/hooks/usePlanList";
import { usePlanSwitching } from "@/hooks/usePlanSwitching";
import {
  getOwnedPlanName,
  getSharedPlanName,
  getSharedPlanSubjectName,
} from "@/lib/planDisplay";

interface HeaderProps {
  onMenuPress: () => void;
}

/**
 * Top bar. Shows whose plan is open whenever it isn't the user's own:
 * - a plan shared with the user: its name, with a button back to their plan
 * - a plan the user manages for someone else: its name
 *
 * With more than one plan to choose from, the left side becomes the plan
 * switcher: the open plan's name (also "My plan"), which opens the list of
 * plans when tapped.
 */
export function Header({ onMenuPress }: HeaderProps) {
  const insets = useSafeAreaInsets();
  const {
    isViewingSharedPlan,
    sharedPlanInfo,
    activeOwnedPlan,
    switchBackToOwnedPlan,
  } = usePlanSwitching();
  const { reachableCount } = usePlanList();
  const hasPlansToSwitchBetween = reachableCount > 1;

  const managedPlan =
    !isViewingSharedPlan && activeOwnedPlan?.planType === "dependent"
      ? activeOwnedPlan
      : null;

  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top },
        isViewingSharedPlan && styles.containerShared,
      ]}
    >
      <View style={styles.content}>
        {/* Left: the plan switcher, else whose plan this is, else a spacer */}
        {hasPlansToSwitchBetween ? (
          <View style={styles.planInfo}>
            <PlanSwitcher onSharedBar={isViewingSharedPlan} />
          </View>
        ) : isViewingSharedPlan && sharedPlanInfo ? (
          <View style={styles.planInfo}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {getSharedPlanSubjectName(sharedPlanInfo)
                  .charAt(0)
                  .toUpperCase()}
              </Text>
            </View>
            <Text style={styles.sharedPlanText} numberOfLines={1}>
              {getSharedPlanName(sharedPlanInfo)}
            </Text>
          </View>
        ) : managedPlan ? (
          <View style={styles.planInfo}>
            <View style={[styles.avatar, styles.avatarManaged]}>
              <Text style={styles.avatarText}>
                {(managedPlan.forName ?? "").charAt(0).toUpperCase()}
              </Text>
            </View>
            <Text style={styles.managedPlanText} numberOfLines={1}>
              {getOwnedPlanName(managedPlan)}
            </Text>
          </View>
        ) : (
          <View style={styles.spacer} />
        )}

        {/* Right: return button (when on a shared plan) + hamburger */}
        <View style={styles.rightActions}>
          {isViewingSharedPlan && activeOwnedPlan && (
            <Pressable
              onPress={switchBackToOwnedPlan}
              style={({ pressed }) => [
                styles.returnButton,
                pressed && styles.returnButtonPressed,
              ]}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Back to ${getOwnedPlanName(activeOwnedPlan)}`}
            >
              <Text style={styles.returnButtonText} numberOfLines={1}>
                {getOwnedPlanName(activeOwnedPlan)}
              </Text>
            </Pressable>
          )}
          <Pressable
            onPress={onMenuPress}
            style={({ pressed }) => [
              styles.menuButton,
              pressed && styles.menuButtonPressed,
            ]}
            hitSlop={8}
          >
            <View style={styles.menuIcon}>
              <View
                style={[
                  styles.menuLine,
                  isViewingSharedPlan && styles.menuLineShared,
                ]}
              />
              <View
                style={[
                  styles.menuLine,
                  isViewingSharedPlan && styles.menuLineShared,
                ]}
              />
              <View
                style={[
                  styles.menuLine,
                  isViewingSharedPlan && styles.menuLineShared,
                ]}
              />
            </View>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.background,
  },
  containerShared: {
    backgroundColor: colors.featureFamilyTint,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  spacer: {
    width: 36,
  },
  // Whose plan is open (left side)
  planInfo: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    gap: spacing.sm,
  },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.featureFamily,
    justifyContent: "center",
    alignItems: "center",
  },
  avatarText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: 11,
    color: colors.surface,
  },
  avatarManaged: {
    backgroundColor: colors.primary,
  },
  sharedPlanText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.bodySmall,
    color: colors.featureFamilyDark,
    flex: 1,
  },
  managedPlanText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.bodySmall,
    color: colors.textPrimary,
    flex: 1,
  },
  // Right actions
  rightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  returnButton: {
    maxWidth: 160,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: 16,
    backgroundColor: colors.primary,
  },
  returnButtonPressed: {
    backgroundColor: colors.primaryPressed,
  },
  returnButtonText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.bodySmall,
    color: colors.surface,
  },
  menuButton: {
    padding: spacing.xs,
    borderRadius: 8,
  },
  menuButtonPressed: {
    backgroundColor: colors.surfaceSecondary,
  },
  menuIcon: {
    width: 20,
    height: 16,
    justifyContent: "space-between",
  },
  menuLine: {
    width: 20,
    height: 2,
    backgroundColor: colors.textPrimary,
    borderRadius: 1,
  },
  menuLineShared: {
    backgroundColor: colors.featureFamilyDark,
  },
});
