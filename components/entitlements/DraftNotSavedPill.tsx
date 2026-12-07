/**
 * DraftNotSavedPill - Floating notice for a draft the free plan can't hold
 *
 * Shown on a new item after the server refused to create it for being over a
 * free-plan limit. The draft stays on screen; tapping the pill opens the
 * upgrade prompt, and the draft saves itself once the user upgrades.
 */

import { borderRadius, colors, spacing, typography } from "@/constants/theme";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

interface DraftNotSavedPillProps {
  /** Opens the upgrade prompt. */
  onPress: () => void;
}

export function DraftNotSavedPill({ onPress }: DraftNotSavedPillProps) {
  const insets = useSafeAreaInsets();

  return (
    <Animated.View
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(200)}
      style={[styles.container, { bottom: insets.bottom + spacing.md }]}
    >
      <Pressable
        style={styles.pill}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel="Not saved yet. Your free plan is full. See plans."
      >
        <Ionicons
          name="cloud-offline-outline"
          size={16}
          color={colors.textSecondary}
          style={styles.icon}
        />
        <Text style={styles.text} numberOfLines={1}>
          Not saved yet · free plan is full
        </Text>
        <Text style={styles.action}>See plans</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    zIndex: 100,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    maxWidth: "90%",
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: colors.textPrimary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 4,
  },
  icon: {
    marginRight: spacing.xs,
  },
  text: {
    fontSize: typography.sizes.bodySmall,
    fontFamily: typography.fontFamily.medium,
    color: colors.textSecondary,
    flexShrink: 1,
  },
  action: {
    fontSize: typography.sizes.bodySmall,
    fontFamily: typography.fontFamily.semibold,
    color: colors.textPrimary,
    marginLeft: spacing.sm,
  },
});
