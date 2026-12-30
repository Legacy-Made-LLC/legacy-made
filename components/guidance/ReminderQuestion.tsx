/** "Want a quiet reminder now and then?" Asked once, when someone stops. */

import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import type { ReminderFrequency, ReminderPreferences } from "@/api/preferences";
import { colors, spacing, typography } from "@/constants/theme";
import { REMINDER_CHOICES, reminderTime } from "@/lib/guidance/reminders";
import { ChoiceRow, GuideButton, Page, textStyles } from "./ui";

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
        {REMINDER_CHOICES.map(({ value, label }) => (
          <ChoiceRow
            key={value}
            title={label}
            on={value === often}
            onPress={() => setOften(value)}
          />
        ))}
      </View>
      <Text style={styles.note}>
        {reminderTime(saved)} Reminders never show a name or what{"\u2019"}s in
        a plan. You can change this in Settings.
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
  note: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.titleSmall,
    lineHeight: typography.sizes.titleSmall * 1.45,
    color: colors.textSecondary,
    marginTop: spacing.md,
  },
});
