/**
 * Three cards, four answers. Swiping is a shortcut: every answer also has a
 * button, so nobody has to swipe.
 *
 * The answer is given once the card has slid away. Undo during the slide
 * brings the same card back, and a second swipe can't answer it twice.
 */

import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useRef } from "react";
import {
  AccessibilityInfo,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { borderRadius, colors, spacing, typography } from "@/constants/theme";
import { TASK } from "@/lib/guidance/catalog";
import { isCaring, type PlanSnapshot, type Swipe } from "@/lib/guidance/engine";
import { voice } from "@/lib/guidance/words";
import { GuideButton, PILLAR_LOOK } from "./ui";

const MOTION = {
  /** How far a card must be dragged to count, in points */
  threshold: 80,
  /** How far it travels off screen */
  away: 480,
  leaveMs: 200,
  returnMs: 160,
};

interface SwipeCardsProps {
  s: PlanSnapshot;
  title: string;
  keys: string[];
  index: number;
  canUndo: boolean;
  onAnswer: (key: string, answer: Swipe) => void;
  onUndo: () => void;
  onClose: () => void;
}

export function SwipeCards({
  s,
  title,
  keys,
  index,
  canUndo,
  onAnswer,
  onUndo,
  onClose,
}: SwipeCardsProps) {
  const task = TASK[keys[index]];
  const undoSlide = useRef<(() => boolean) | null>(null);

  const handleUndo = () => {
    // A card still sliding away hasn't been answered yet: just bring it back.
    if (undoSlide.current?.()) return;
    if (canUndo) onUndo();
  };

  return (
    <View style={styles.screen}>
      <View style={styles.top}>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Save and close"
          style={styles.topButton}
        >
          <Ionicons name="close" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text style={styles.title}>{title}</Text>
        <Pressable
          onPress={handleUndo}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canUndo }}
          style={[styles.topButton, styles.undo]}
        >
          <Text style={[styles.undoText, !canUndo && styles.undoQuiet]}>
            Undo
          </Text>
        </Pressable>
      </View>

      <View
        style={styles.dots}
        accessible
        accessibilityLabel={`Card ${index + 1} of ${keys.length}`}
      >
        {keys.map((key, i) => (
          <View key={key} style={[styles.dot, i <= index && styles.dotOn]} />
        ))}
      </View>

      {/* Keyed by task, so every card starts in the middle */}
      <OneCard
        key={task.key}
        s={s}
        taskKey={task.key}
        hasMore={index < keys.length - 1}
        onAnswer={onAnswer}
        undoSlide={undoSlide}
      />
    </View>
  );
}

function OneCard({
  s,
  taskKey,
  hasMore,
  onAnswer,
  undoSlide,
}: {
  s: PlanSnapshot;
  taskKey: string;
  hasMore: boolean;
  onAnswer: (key: string, answer: Swipe) => void;
  undoSlide: React.RefObject<(() => boolean) | null>;
}) {
  const task = TASK[taskKey];
  const words = voice(taskKey, s);
  // A screen reader stays on the button that was tapped, so say the new card.
  const spoken = `${task.name}. ${words.q} ${words.hint}`;
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(spoken);
  }, [spoken]);

  const look = PILLAR_LOOK[task.pillar];
  const stillMotion = useReducedMotion();
  const x = useSharedValue(0);
  const fade = useSharedValue(1);
  const leaving = useRef<Swipe | null>(null);
  // Same thing for the gesture: once a card is on its way, a finger can't stop it
  const isLeaving = useSharedValue(false);

  const finish = () => {
    const answer = leaving.current;
    if (!answer) return; // brought back by Undo
    leaving.current = null;
    undoSlide.current = null;
    onAnswer(taskKey, answer);
  };

  const leave = (answer: Swipe) => {
    if (leaving.current) return;
    leaving.current = answer;
    isLeaving.value = true;
    undoSlide.current = () => {
      if (!leaving.current) return false;
      leaving.current = null;
      isLeaving.value = false;
      undoSlide.current = null;
      cancelAnimation(x);
      cancelAnimation(fade);
      x.value = withTiming(0, { duration: MOTION.returnMs });
      fade.value = withTiming(1, { duration: MOTION.returnMs });
      return true;
    };
    if (stillMotion) {
      finish();
      return;
    }
    // Runs even if the slide was cut short, so an answer is never left hanging.
    // Undo clears `leaving` first, which makes this do nothing.
    const done = () => {
      "worklet";
      runOnJS(finish)();
    };
    if (answer === "right" || answer === "left")
      x.value = withTiming(
        answer === "right" ? MOTION.away : -MOTION.away,
        { duration: MOTION.leaveMs },
        done,
      );
    else fade.value = withTiming(0, { duration: MOTION.leaveMs }, done);
  };

  const release = (moved: number) => {
    if (leaving.current) return;
    if (moved > MOTION.threshold) leave("right");
    else if (moved < -MOTION.threshold) leave("left");
    else x.value = withTiming(0, { duration: MOTION.returnMs });
  };

  // Sideways only, so the page can still scroll with large text.
  const pan = Gesture.Pan()
    .activeOffsetX([-12, 12])
    .failOffsetY([-16, 16])
    .onUpdate((e) => {
      if (!isLeaving.value) x.value = e.translationX;
    })
    .onEnd((e, finished) => {
      // Interrupted, by a call for example: put the card back, answer nothing
      runOnJS(release)(finished ? e.translationX : 0);
    });

  const cardStyle = useAnimatedStyle(() => ({
    opacity: fade.value,
    transform: [{ translateX: x.value }, { rotate: `${x.value / 24}deg` }],
  }));
  const yesStyle = useAnimatedStyle(() => ({
    opacity: Math.min(Math.max(x.value / 60, 0), 1),
  }));
  const noStyle = useAnimatedStyle(() => ({
    opacity: Math.min(Math.max(-x.value / 60, 0), 1),
  }));

  return (
    <>
      <View style={styles.stage}>
        {hasMore && <View style={[styles.card, styles.behind]} />}
        <GestureDetector gesture={pan}>
          <Animated.View style={[styles.card, cardStyle]}>
            <View style={styles.stamps}>
              <Animated.Text style={[styles.stamp, styles.yes, yesStyle]}>
                Taken care of
              </Animated.Text>
              <Animated.Text style={[styles.stamp, styles.no, noStyle]}>
                Not yet
              </Animated.Text>
            </View>
            {/* Scrolls up and down when large text needs more room */}
            <ScrollView
              contentContainerStyle={styles.middle}
              alwaysBounceVertical={false}
              showsVerticalScrollIndicator={false}
            >
              <View style={[styles.icon, { backgroundColor: look.tint }]}>
                <Ionicons name={look.icon} size={30} color={look.dark} />
              </View>
              <Text style={[styles.name, { color: look.dark }]}>
                {task.name}
              </Text>
              <Text style={styles.question} accessibilityRole="header">
                {words.q}
              </Text>
              <Text style={styles.hint}>{words.hint}</Text>
            </ScrollView>
          </Animated.View>
        </GestureDetector>
      </View>

      <View style={styles.row}>
        <GuideButton
          title="Not yet"
          look="outline"
          style={styles.half}
          onPress={() => leave("left")}
        />
        <GuideButton
          title="Taken care of"
          style={styles.half}
          onPress={() => leave("right")}
        />
      </View>
      <View style={styles.quietRow}>
        <QuietAnswer title="Not sure" onPress={() => leave("unsure")} />
        {task.skippable && (
          <QuietAnswer
            title={isCaring(s) ? "Doesn't apply" : "Doesn't apply to me"}
            onPress={() => leave("aside")}
          />
        )}
      </View>
    </>
  );
}

function QuietAnswer({
  title,
  onPress,
}: {
  title: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.quiet, pressed && styles.quietPressed]}
    >
      <Text style={styles.quietText}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: spacing.lg },
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  topButton: { minWidth: 64, minHeight: 44, justifyContent: "center" },
  title: {
    flex: 1,
    textAlign: "center",
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.body,
    color: colors.textPrimary,
  },
  undo: { alignItems: "flex-end" },
  undoText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.titleSmall,
    color: colors.primaryStrong,
  },
  undoQuiet: { color: colors.textSecondary },
  dots: {
    flexDirection: "row",
    justifyContent: "center",
    gap: spacing.sm,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.border,
  },
  dotOn: { backgroundColor: colors.primary },
  stage: { flex: 1, marginBottom: spacing.lg },
  card: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: borderRadius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  behind: { top: 20, left: 16, right: 16, bottom: -10 },
  stamps: {
    flexDirection: "row",
    justifyContent: "space-between",
    height: 34,
  },
  stamp: {
    borderRadius: 17,
    overflow: "hidden",
    paddingHorizontal: spacing.md,
    lineHeight: 34,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.titleSmall,
  },
  yes: { backgroundColor: colors.primaryStrong, color: colors.surface },
  no: { backgroundColor: colors.divider, color: colors.featureInformationDark },
  middle: { flexGrow: 1, alignItems: "center", justifyContent: "center" },
  icon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  name: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.bodySmall,
    marginBottom: spacing.sm + 4,
  },
  question: {
    fontFamily: typography.fontFamily.serif,
    fontSize: typography.sizes.displayMedium,
    lineHeight: typography.sizes.displayMedium * 1.45,
    color: colors.textPrimary,
    textAlign: "center",
    marginBottom: spacing.md,
  },
  hint: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    lineHeight: typography.sizes.body * typography.lineHeights.normal,
    color: colors.textSecondary,
    textAlign: "center",
  },
  row: { flexDirection: "row", gap: spacing.sm + 4 },
  half: { flex: 1, paddingHorizontal: spacing.sm },
  quietRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    columnGap: spacing.lg,
    paddingTop: spacing.sm,
  },
  quiet: { minHeight: 44, justifyContent: "center" },
  quietPressed: { opacity: 0.6 },
  quietText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.titleSmall,
    color: colors.textSecondary,
  },
});
