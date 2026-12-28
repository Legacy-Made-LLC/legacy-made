/** Every part of the plan on one page, with where each one stands. */

import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { borderRadius, colors, spacing, typography } from "@/constants/theme";
import type { Standing } from "@/lib/guidance/engine";
import type { Overview, OverviewRow } from "@/lib/guidance/overview";
import { atStart } from "@/lib/guidance/person";
import { PILLAR_LOOK, textStyles } from "./ui";

const TAG: Record<Standing, { text: string; back: string }> = {
  complete: { text: colors.surface, back: colors.primaryStrong },
  ready: { text: colors.featureInformationDark, back: "#DCE6D7" },
  started: { text: "#6A4A00", back: "#FBF1DC" },
  unwritten: { text: "#6A4A00", back: "#FBF1DC" },
  find_out: { text: colors.featureWishesDark, back: colors.featureWishesTint },
  todo: { text: "#555555", back: colors.divider },
  unreadable: { text: "#555555", back: colors.divider },
  set_aside: { text: colors.textSecondary, back: colors.surfaceSecondary },
  unsorted: { text: colors.textSecondary, back: colors.surfaceSecondary },
};

export function PlanOverview({
  name,
  overview,
  onOpen,
  onWords,
  onBack,
}: {
  /** Who the plan is for, on someone else's */
  name?: string;
  /** Null while the plan loads: never shown as an empty plan */
  overview: Overview | null;
  onOpen: (row: OverviewRow) => void;
  onWords: (row: OverviewRow) => void;
  onBack: () => void;
}) {
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Pressable
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel="Back"
        style={({ pressed }) => [styles.back, pressed && styles.pressed]}
      >
        <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
      </Pressable>
      <Text style={textStyles.heading} accessibilityRole="header">
        {name ? `${atStart(name)}'s whole plan` : "The whole plan"}
      </Text>
      <Text style={styles.line}>
        {overview
          ? `${overview.settled} of ${overview.total} settled. No order, no deadline. Open anything.`
          : "Opening your plan..."}
      </Text>

      {overview?.groups.map((group) => (
        <View key={group.pillar}>
          <Text
            style={[styles.group, { color: PILLAR_LOOK[group.pillar].dark }]}
            accessibilityRole="header"
          >
            {group.title}
          </Text>
          <View style={styles.list}>
            {group.rows.map((row, i) => (
              <View key={row.key} style={i > 0 && styles.divided}>
                <Pressable
                  onPress={() => onOpen(row)}
                  accessibilityRole="button"
                  accessibilityLabel={[row.name, row.label, row.note]
                    .filter(Boolean)
                    .join(", ")}
                  style={({ pressed }) => [
                    styles.row,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.names}>
                    <Text style={styles.name}>{row.name}</Text>
                    {row.note && <Text style={styles.note}>{row.note}</Text>}
                  </View>
                  <View
                    style={[
                      styles.tag,
                      { backgroundColor: TAG[row.standing].back },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tagText,
                        { color: TAG[row.standing].text },
                      ]}
                    >
                      {row.label}
                    </Text>
                  </View>
                </Pressable>
                {row.asksWords && (
                  <Pressable
                    onPress={() => onWords(row)}
                    accessibilityRole="button"
                    accessibilityLabel={`${row.note ? "Change whose words these are" : "Whose words are these?"} ${row.name}`}
                    style={({ pressed }) => [
                      styles.words,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.wordsText}>
                      {row.note ? "Change" : "Whose words are these?"}
                    </Text>
                  </Pressable>
                )}
              </View>
            ))}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  back: { width: 44, height: 44, justifyContent: "center" },
  pressed: { opacity: 0.6 },
  line: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.titleSmall,
    lineHeight: typography.sizes.titleSmall * 1.45,
    color: colors.textSecondary,
  },
  group: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.titleSmall,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  list: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.lg,
    paddingHorizontal: spacing.md,
  },
  row: {
    minHeight: 52,
    flexDirection: "row",
    flexWrap: "wrap",
    alignContent: "center",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: spacing.sm + 2,
    rowGap: spacing.xs,
    paddingVertical: spacing.sm,
  },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  words: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
  },
  wordsText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.bodySmall,
    color: colors.featureWishesDark,
  },
  names: { flexShrink: 1 },
  note: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    marginTop: 2,
  },
  name: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.titleSmall,
    color: colors.textPrimary,
  },
  tag: {
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: spacing.xs,
  },
  tagText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: 13,
  },
});
