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
 *   this plan's rows wait, on whichever screen they are.
 * - Anything that went wrong is said under the row, never in a toast.
 *
 * Only for plans the user owns. A trusted contact never sees this.
 */

import { useIsFocused } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import type { Plan } from "@/api/types";
import { colors, spacing, typography } from "@/constants/theme";
import {
  type PlanEscrowSwitch,
  usePlanEscrowSwitch,
} from "@/hooks/usePlanEscrowSwitch";
import { getOwnedPlanNameInSentence } from "@/lib/planDisplay";

/** How long a note under the row takes to fade in or out. */
const NOTE_FADE_MS = 200;

/** Wait after a fade-out before the note is unmounted. */
const NOTE_REMOVE_BUFFER_MS = 50;

/** Extra touch area around the switch, so its target is at least 44pt tall. */
const SWITCH_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

/**
 * Ask once before turning Legacy Made recovery off for a plan. The same
 * question wherever the setting can be turned off.
 *
 * @param plan the plan the setting belongs to
 * @param onConfirm called when the user chooses "Turn off"
 */
export function confirmTurnOffPlanRecovery(
  plan: Plan,
  onConfirm: () => void,
): void {
  Alert.alert(
    `Turn off Legacy Made recovery for ${getOwnedPlanNameInSentence(plan)}?`,
    "Legacy Made will no longer store a copy of this plan’s key. You’ll need another recovery method for this plan if you lose your device.",
    [
      { text: "Keep it on", style: "cancel" },
      { text: "Turn off", style: "destructive", onPress: onConfirm },
    ],
  );
}

/** The notes a plan's switch can show under it; null for nothing to say. */
export interface PlanRecoveryNotes {
  /** The setting couldn't be read */
  loadFailed: string | null;
  /** The plan can't be turned on from this device yet */
  key: string | null;
  /** The last change failed */
  error: string | null;
}

/**
 * What to say under a plan's switch. The same words wherever the setting
 * is shown.
 *
 * @param plan the plan the setting belongs to
 * @param planSwitch the plan's switch (see usePlanEscrowSwitch)
 */
export function getPlanRecoveryNotes(
  plan: Plan,
  {
    state,
    needsKeyOnThisDevice,
    failedChange,
  }: Pick<PlanEscrowSwitch, "state" | "needsKeyOnThisDevice" | "failedChange">,
): PlanRecoveryNotes {
  return {
    loadFailed:
      state === "failed" ? "We couldn’t load this setting just now." : null,
    key: needsKeyOnThisDevice
      ? `${getOwnedPlanNameInSentence(plan, "start")} isn’t on this device yet. Open it to restore it here, then turn this on.`
      : null,
    error:
      failedChange === "on"
        ? "This couldn’t be turned on just now. Please try again in a moment."
        : failedChange === "off"
          ? "This couldn’t be turned off just now. Please try again in a moment."
          : null,
  };
}

/**
 * Tell VoiceOver about a change that failed. iOS has no live regions, so
 * the note is announced; Android reads it from its live region.
 *
 * - Only on the screen in front: the same plan's setting can be mounted on
 *   a screen underneath.
 * - Only when the note appears or changes, not for one already there when
 *   the screen mounts.
 *
 * @param errorNote the failure note on screen, or null
 */
export function useAnnounceRecoveryError(errorNote: string | null): void {
  const isScreenFocused = useIsFocused();
  const lastErrorNote = useRef(errorNote);
  useEffect(() => {
    if (errorNote === lastErrorNote.current) return;
    lastErrorNote.current = errorNote;
    if (errorNote && isScreenFocused && Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(errorNote);
    }
  }, [errorNote, isScreenFocused]);
}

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

interface RowNoteProps {
  /** What the note says; null when there is nothing to say */
  text: string | null;
  /** True for something that went wrong (shown in the error color) */
  isError?: boolean;
  /** A quiet action under the note, e.g. "Try again" */
  action?: { label: string; onPress: () => void };
}

/**
 * A note under the row. It fades in and out and opens and closes its own
 * space over the same time, so nothing below it jumps.
 */
function RowNote({ text, isError = false, action }: RowNoteProps) {
  // 1. Keep the last text on screen while the note fades out.
  const [shownText, setShownText] = useState(text);
  if (text !== null && text !== shownText) setShownText(text);
  const isVisible = text !== null;

  // 2. One value drives both the fade and the height: 0 closed, 1 open.
  const openness = useSharedValue(0);
  const contentHeight = useSharedValue(0);
  useEffect(() => {
    openness.value = withTiming(isVisible ? 1 : 0, { duration: NOTE_FADE_MS });
    if (isVisible) return;
    // Once it has faded out, take the text away. The short wait on top
    // lets the last frame of the fade land first.
    const timer = setTimeout(
      () => setShownText(null),
      NOTE_FADE_MS + NOTE_REMOVE_BUFFER_MS,
    );
    return () => clearTimeout(timer);
  }, [isVisible, openness]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: openness.value,
    height: contentHeight.value * openness.value,
  }));

  if (shownText === null) return null;

  return (
    <Animated.View
      style={[styles.noteSpace, animatedStyle]}
      pointerEvents={isVisible ? "auto" : "none"}
      // A note on its way out is no longer there for a screen reader.
      accessibilityElementsHidden={!isVisible}
      importantForAccessibility={isVisible ? "auto" : "no-hide-descendants"}
    >
      {/* 3. Laid out at its full height whatever the space shows of it, so
          the height to open to is known. */}
      <View
        style={styles.noteContent}
        onLayout={(event) => {
          contentHeight.value = event.nativeEvent.layout.height;
        }}
      >
        <Text
          style={[styles.note, isError && styles.error]}
          // Android reads a new note aloud by itself; iOS is told in
          // PlanRecoverySwitch.
          accessibilityLiveRegion={isError ? "polite" : "none"}
        >
          {shownText}
        </Text>
        {action ? (
          <Pressable
            style={styles.noteAction}
            onPress={action.onPress}
            accessibilityRole="button"
          >
            <Text style={styles.noteActionText}>{action.label}</Text>
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
  );
}

export function PlanRecoverySwitch({
  plan,
  title,
  description,
}: PlanRecoverySwitchProps) {
  const planNameInSentence = getOwnedPlanNameInSentence(plan);
  const planSwitch = usePlanEscrowSwitch(plan);
  const {
    state,
    isOn,
    since,
    isPending,
    needsKeyOnThisDevice,
    turnOn,
    turnOff,
    retryLoad,
  } = planSwitch;

  // The switch follows the server's setting, not the tap: until a change is
  // confirmed it shows the old value (React Native moves it back).
  const handleValueChange = (wantsOn: boolean) => {
    if (wantsOn) turnOn();
    else confirmTurnOffPlanRecovery(plan, turnOff);
  };

  const notes = getPlanRecoveryNotes(plan, planSwitch);
  useAnnounceRecoveryError(notes.error);

  const accessibilityLabel = `Legacy Made recovery for ${planNameInSentence}`;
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
                  ? `Updating Legacy Made recovery for ${planNameInSentence}`
                  : `Loading Legacy Made recovery for ${planNameInSentence}`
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
              accessibilityHint={notes.key ?? undefined}
            />
          ) : null}
        </View>
      </View>

      <RowNote
        text={notes.loadFailed}
        action={{ label: "Try again", onPress: retryLoad }}
      />
      <RowNote text={notes.key} />
      <RowNote text={notes.error} isError />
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
  // The room a note takes up; its height is animated (see RowNote)
  noteSpace: {
    overflow: "hidden",
  },
  // The note itself, out of the flow so it keeps its full height while
  // its space opens or closes
  noteContent: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingTop: spacing.sm,
  },
  note: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.relaxed,
  },
  error: {
    color: colors.error,
  },
  // A quiet text button. The 44pt target is its own height, not hit slop:
  // touches outside the note's clipped space wouldn't reach it.
  noteAction: {
    alignSelf: "flex-start",
    minHeight: 44,
    justifyContent: "center",
  },
  noteActionText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.bodySmall,
    color: colors.primaryStrong,
  },
});
