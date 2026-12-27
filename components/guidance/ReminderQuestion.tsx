/** "Want a quiet reminder now and then?" Asked once, when someone stops. */

import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { ReminderFrequency, ReminderPreferences } from "@/api/preferences";
import { borderRadius, colors, spacing, typography } from "@/constants/theme";
import { REMINDER_CHOICES, reminderTime } from "@/lib/guidance/reminders";
import { GuideButton, Page, textStyles } from "./ui";

export function ReminderQuestion({
  saved,
  opensSettings,
  onAccept,
  onDecline,
}: {
  saved: ReminderPreferences | undefined;
  /** The phone won't show its own question again, only Settings can allow it */
  opensSettings: boolean;
  onAccept: (frequency: ReminderFrequency) => void;
  onDecline: () => void;
}) {
  const [often, setOften] = useState<ReminderFrequency>(
    saved?.frequency ?? "weekly",
  );
  return (
    <Page
      footer={
        <>
          <GuideButton title="Remind me" onPress={() => onAccept(often)} />
          <GuideButton title="No thanks" look="quiet" onPress={onDecline} />
        </>
      }
    >
      <Text style={textStyles.heading} accessibilityRole="header">
        Want a quiet reminder now and then?
      </Text>
      <Text style={textStyles.lead}>
        Just a nudge to come back when you have a minute.
      </Text>
      <View style={styles.choices} accessibilityRole="radiogroup">
        {REMINDER_CHOICES.map(({ value, label }) => {
          const on = value === often;
          return (
            <Pressable
              key={value}
              onPress={() => setOften(value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={({ pressed }) => [
                styles.choice,
                on && styles.choiceOn,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.choiceText}>{label}</Text>
              <View style={[styles.ring, on && styles.ringOn]} />
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.note}>
        {reminderTime(saved)} Reminders never show a name or what{"\u2019"}s in
        your plan. You can change this in Settings.
      </Text>
      {opensSettings && (
        <Text style={styles.note}>
          Notifications are off for Legacy Made, so we{"\u2019"}ll open your
          phone{"\u2019"}s settings to turn them on.
        </Text>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  choices: { gap: spacing.sm + 2 },
  choice: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.lg,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  choiceOn: {
    borderColor: colors.primaryStrong,
    backgroundColor: colors.featureInformationTint,
  },
  pressed: { opacity: 0.85 },
  choiceText: {
    flex: 1,
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.body,
    color: colors.textPrimary,
  },
  ring: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.controlTrackOff,
    backgroundColor: colors.surface,
  },
  ringOn: { borderWidth: 6, borderColor: colors.primaryStrong },
  note: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.titleSmall,
    lineHeight: typography.sizes.titleSmall * 1.45,
    color: colors.textSecondary,
    marginTop: spacing.md,
  },
});
