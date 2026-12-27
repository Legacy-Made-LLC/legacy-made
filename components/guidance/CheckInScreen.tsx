/** "Is this still right?" One finished section at a time. */

import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { borderRadius, colors, spacing, typography } from "@/constants/theme";
import { TASK } from "@/lib/guidance/catalog";
import { monthAndYear, savedNames } from "@/lib/guidance/checkin";
import {
  isCaring,
  lastChecked,
  type PlanSnapshot,
} from "@/lib/guidance/engine";
import { GuideButton, Page, PILLAR_LOOK, textStyles } from "./ui";

export function CheckInScreen({
  s,
  stepKey,
  index,
  total,
  onRight,
  onChanged,
  onLater,
}: {
  s: PlanSnapshot;
  stepKey: string;
  index: number;
  total: number;
  onRight: () => void;
  onChanged: () => void;
  onLater: () => void;
}) {
  const task = TASK[stepKey];
  const look = PILLAR_LOOK[task.pillar];
  const names = savedNames(s.items[stepKey]);
  const when = monthAndYear(lastChecked(stepKey, s));
  return (
    <Page
      footer={
        <>
          <GuideButton title="Still right" onPress={onRight} />
          <GuideButton
            title="Something's changed"
            look="outline"
            onPress={onChanged}
            style={styles.second}
          />
          <GuideButton title="Not now" look="quiet" onPress={onLater} />
        </>
      }
    >
      {total > 1 && (
        <Text style={styles.count}>
          {index + 1} of {total}
        </Text>
      )}
      <Text style={textStyles.heading} accessibilityRole="header">
        {isCaring(s)
          ? `Is this still right for ${s.name}?`
          : "Is this still right?"}
      </Text>
      <View style={[styles.card, { backgroundColor: look.tint }]}>
        <Text style={styles.name}>{task.name}</Text>
        {names !== "" && <Text style={styles.body}>{names}</Text>}
        {when !== "" && (
          <Text style={[styles.when, { color: look.dark }]}>
            Last looked at in {when}
          </Text>
        )}
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  count: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  card: {
    borderRadius: borderRadius.xl,
    padding: 20,
    marginTop: spacing.sm,
    gap: spacing.xs + 2,
  },
  name: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.titleLarge,
    color: colors.textPrimary,
  },
  body: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    lineHeight: typography.sizes.body * typography.lineHeights.normal,
    color: colors.textPrimary,
  },
  when: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.bodySmall,
  },
  second: { marginTop: spacing.sm },
});
