/**
 * PlanAvatar - The round initial chip that marks a plan
 *
 * Each plan keeps one quiet accent color (see getPlanAccent), so the same
 * plan looks the same in the Plans tab, the header and the quick switcher.
 *
 * Also exports OpenNowBadge, the small mark on the plan that is open.
 */

import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { borderRadius, colors, spacing, typography } from "@/constants/theme";
import type { PlanAccent } from "@/lib/planDisplay";

interface PlanAvatarProps {
  /** Letter to show; "" shows a person icon instead */
  initial: string;
  accent: PlanAccent;
  /** Diameter in points. Defaults to 44. */
  size?: number;
}

/** Share of the chip's diameter the letter takes up. */
const INITIAL_SCALE = 0.4;

/**
 * A plan's initial on its accent color. Decorative: the plan's name is
 * always next to it, so screen readers skip the chip.
 */
export function PlanAvatar({ initial, accent, size = 44 }: PlanAvatarProps) {
  const glyphSize = Math.round(size * INITIAL_SCALE);

  return (
    <View
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: accent.background,
        },
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {initial ? (
        <Text
          style={[styles.initial, { fontSize: glyphSize, color: accent.text }]}
          allowFontScaling={false}
        >
          {initial}
        </Text>
      ) : (
        <Ionicons name="person" size={glyphSize} color={accent.text} />
      )}
    </View>
  );
}

/** The calm "Open now" mark on the plan that is open. */
export function OpenNowBadge() {
  return (
    <View style={styles.badge}>
      <View style={styles.badgeDot} />
      <Text style={styles.badgeText}>Open now</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: {
    justifyContent: "center",
    alignItems: "center",
  },
  initial: {
    fontFamily: typography.fontFamily.semibold,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.featureInformationTint,
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
  badgeText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.caption,
    color: colors.primaryStrong,
  },
});
