/**
 * PlanCard - One plan in the Plans tab
 *
 * Shows the plan's chip, name, a short second line, and "Open now" on the
 * plan that is open. Tapping it opens the plan's detail screen; it never
 * switches plans by itself.
 */

import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { PressableCard } from "@/components/ui/Card";
import { colors, spacing, typography } from "@/constants/theme";
import type { PlanAccent } from "@/lib/planDisplay";

import { OpenNowBadge, PlanAvatar } from "./PlanAvatar";

interface PlanCardProps {
  /** The plan's name: "My plan", "Linda's plan" or a nickname */
  name: string;
  /** Short second line ("Linda Ray · Mother"), or null for none */
  detail: string | null;
  /** Letter for the chip; "" shows a person icon */
  initial: string;
  accent: PlanAccent;
  /** True for the plan that is open right now */
  isOpen: boolean;
  onPress: () => void;
}

export function PlanCard({
  name,
  detail,
  initial,
  accent,
  isOpen,
  onPress,
}: PlanCardProps) {
  const spokenParts = [name, detail, isOpen ? "Open now" : null].filter(
    Boolean,
  );

  return (
    <PressableCard
      onPress={onPress}
      style={styles.card}
      accessibilityLabel={spokenParts.join(", ")}
      accessibilityHint="Shows this plan's details"
    >
      <View style={styles.row}>
        <PlanAvatar initial={initial} accent={accent} />
        <View style={styles.info}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          {detail && (
            <Text style={styles.detail} numberOfLines={1}>
              {detail}
            </Text>
          )}
          {isOpen && (
            <View style={styles.badgeRow}>
              <OpenNowBadge />
            </View>
          )}
        </View>
        <Ionicons
          name="chevron-forward"
          size={20}
          color={colors.textTertiary}
          style={styles.chevron}
        />
      </View>
    </PressableCard>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: spacing.sm,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  info: {
    flex: 1,
    marginLeft: spacing.md,
    gap: 2,
  },
  name: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.titleMedium,
    color: colors.textPrimary,
  },
  detail: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
  },
  badgeRow: {
    marginTop: spacing.xs,
  },
  chevron: {
    marginLeft: spacing.sm,
  },
});
