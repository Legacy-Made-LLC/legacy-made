/**
 * PlanRecoverySwitch - One plan's Legacy Made recovery switch
 *
 * The same row on the Legacy Made recovery screen (one per owned plan) and
 * on a plan's page, so the two can't drift apart.
 *
 * - On: Legacy Made keeps a protected backup of the plan's key.
 * - Off: it keeps none. That is the owner's choice; the row says nothing
 *   more about it.
 * - Turning on happens at once. Turning off asks first, because it removes
 *   a way back into the plan.
 * - While a change is on its way, a spinner takes the switch's place. Only
 *   this row waits.
 * - Anything that went wrong is said under the row, never in a toast.
 *
 * Only for plans the user owns. A trusted contact never sees this.
 */

import React from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import type { Plan } from "@/api/types";
import { colors, spacing, typography } from "@/constants/theme";
import { usePlanEscrowSwitch } from "@/hooks/usePlanEscrowSwitch";
import { getOwnedPlanName } from "@/lib/planDisplay";

/** Fade for a note that appears under the row (as in PlanSubjectForm). */
const NOTE_FADE_MS = 200;

/** Extra touch area around the switch, so its target is at least 44pt tall. */
const SWITCH_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

interface PlanRecoverySwitchProps {
  /** A plan the user owns */
  plan: Plan;
  /**
   * The row's heading: the plan's name where several plans are listed,
   * "Legacy Made recovery" on the plan's own page.
   */
  title: string;
  /** An optional line under the heading */
  description?: string;
}

/**
 * @param isoDate an ISO timestamp
 * @returns the date as "Dec 3, 2026"
 */
function formatDate(isoDate: string): string {
  return new Date(isoDate).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function PlanRecoverySwitch({
  plan,
  title,
  description,
}: PlanRecoverySwitchProps) {
  const planName = getOwnedPlanName(plan);
  const {
    state,
    isOn,
    since,
    isPending,
    needsKeyOnThisDevice,
    failedChange,
    turnOn,
    turnOff,
  } = usePlanEscrowSwitch(plan);

  /** Ask once before turning recovery off for the plan. */
  const confirmTurnOff = () => {
    Alert.alert(
      `Turn off Legacy Made recovery for ${planName}?`,
      "Legacy Made will no longer store a copy of this plan’s key. You’ll need another recovery method for this plan if you lose your device.",
      [
        { text: "Keep it on", style: "cancel" },
        { text: "Turn off", style: "destructive", onPress: turnOff },
      ],
    );
  };

  // The switch follows the server's setting, not the tap: until a change is
  // confirmed it shows the old value (React Native moves it back).
  const handleValueChange = (wantsOn: boolean) => {
    if (wantsOn) turnOn();
    else confirmTurnOff();
  };

  const keyNote = needsKeyOnThisDevice
    ? `${planName} isn’t on this device yet. Open it to restore it here, then turn this on.`
    : null;
  const errorNote =
    failedChange === "on"
      ? "This couldn’t be turned on just now. Please try again in a moment."
      : failedChange === "off"
        ? "This couldn’t be turned off just now. Please try again in a moment."
        : null;

  const accessibilityLabel = `Legacy Made recovery for ${planName}`;
  const isBusy = state === "loading" || isPending;

  return (
    <View>
      <View style={styles.row}>
        <View style={styles.text}>
          <Text style={styles.title}>{title}</Text>
          {description ? (
            <Text style={styles.description}>{description}</Text>
          ) : null}
          {isOn && since ? (
            <Text style={styles.since}>Turned on {formatDate(since)}</Text>
          ) : null}
        </View>

        <View style={styles.control}>
          {isBusy ? (
            <ActivityIndicator
              size="small"
              color={colors.primary}
              accessibilityLabel={
                isPending
                  ? `Updating Legacy Made recovery for ${planName}`
                  : `Loading Legacy Made recovery for ${planName}`
              }
            />
          ) : state === "ready" ? (
            <Switch
              value={isOn}
              onValueChange={handleValueChange}
              disabled={needsKeyOnThisDevice}
              hitSlop={SWITCH_HIT_SLOP}
              trackColor={{
                false: colors.controlTrackOff,
                true: colors.primaryStrong,
              }}
              ios_backgroundColor={colors.controlTrackOff}
              // Keep Android's thumb white on the dark track; iOS keeps its
              // default thumb (with shadow)
              thumbColor={
                Platform.OS === "android" ? colors.surface : undefined
              }
              accessibilityLabel={accessibilityLabel}
              accessibilityHint={keyNote ?? undefined}
            />
          ) : null}
        </View>
      </View>

      {state === "failed" && (
        <Text style={styles.note}>We couldn’t load this setting just now.</Text>
      )}

      {keyNote && (
        <Animated.View entering={FadeIn.duration(NOTE_FADE_MS)}>
          <Text style={styles.note}>{keyNote}</Text>
        </Animated.View>
      )}

      {errorNote && (
        <Animated.View entering={FadeIn.duration(NOTE_FADE_MS)}>
          <Text
            style={[styles.note, styles.error]}
            accessibilityLiveRegion="polite"
          >
            {errorNote}
          </Text>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  text: {
    flex: 1,
  },
  title: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.titleMedium,
    color: colors.textPrimary,
  },
  description: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.normal,
    marginTop: 2,
  },
  since: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.caption,
    color: colors.textTertiary,
    marginTop: 2,
  },
  // Holds the switch or the spinner; sized so the row doesn't shift when
  // one replaces the other
  control: {
    minWidth: 52,
    minHeight: 44,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  note: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.relaxed,
    marginTop: spacing.sm,
  },
  error: {
    color: colors.error,
  },
});
