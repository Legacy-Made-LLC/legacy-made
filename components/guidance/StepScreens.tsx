/**
 * The guided screens around a step: where to start, what's next after one,
 * "take a quick look", and the check of what's already saved.
 */

import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { borderRadius, colors, spacing, typography } from "@/constants/theme";
import { TASK } from "@/lib/guidance/catalog";
import {
  canMarkWords,
  conflicts,
  helpsText,
  isCaring,
  nowHelps,
  readyToComplete,
  viewPlan,
  viewTask,
  whoseWords,
  type NextStep,
  type PlanSnapshot,
  type WhoseWords,
} from "@/lib/guidance/engine";
import { viewPath } from "@/lib/guidance/path";
import { askWords } from "@/lib/guidance/ask";
import { atStart } from "@/lib/guidance/person";
import { stepLabel, stepWords } from "@/lib/guidance/words";
import {
  ChoiceRow,
  GuideButton,
  Page,
  PILLAR_LOOK,
  textStyles,
  TickRow,
} from "./ui";

function StepCard({ step, s }: { step: NextStep; s: PlanSnapshot }) {
  const look = PILLAR_LOOK[TASK[step.key].pillar];
  const words = stepWords(step, s);
  return (
    <View style={[styles.stepCard, { backgroundColor: look.tint }]}>
      <Text style={[styles.over, { color: look.dark }]}>{words.reason}</Text>
      <Text style={styles.stepTitle}>{words.title}</Text>
      <Text style={styles.body}>{words.why}</Text>
    </View>
  );
}

// ── Where to start ──────────────────────────────────────────────────────────

export function StartScreen({
  s,
  steps,
  early,
  onStep,
  onLater,
}: {
  s: PlanSnapshot;
  steps: NextStep[];
  /** The cards stopped after two "Not yet" answers */
  early: boolean;
  onStep: (step: NextStep) => void;
  onLater: () => void;
}) {
  const [first, ...others] = steps;
  if (!first) return null;
  return (
    <Page footer={<GuideButton title="Later" look="quiet" onPress={onLater} />}>
      <Text style={textStyles.heading} accessibilityRole="header">
        {early
          ? "That's enough to start."
          : isCaring(s)
            ? `Here's where to start for ${s.name}.`
            : "Here's your starting point."}
      </Text>
      <Text style={textStyles.lead}>
        {early
          ? "Nothing has to be in place yet. One small step is plenty for today."
          : "One small step is enough for today."}
      </Text>
      <StepCard step={first} s={s} />
      <GuideButton
        title="Start now"
        onPress={() => onStep(first)}
        style={styles.startButton}
      />
      {others.length > 0 && (
        <>
          <Text style={styles.subheading}>Or pick a different one</Text>
          {others.map((step) => (
            <Pressable
              key={step.key}
              onPress={() => onStep(step)}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.option,
                pressed && styles.optionPressed,
              ]}
            >
              <Text style={styles.optionText}>{stepWords(step, s).title}</Text>
              <Ionicons
                name="chevron-forward"
                size={16}
                color={colors.textSecondary}
              />
            </Pressable>
          ))}
        </>
      )}
    </Page>
  );
}

// ── After a step ────────────────────────────────────────────────────────────

export function NextScreen({
  s,
  stepKey,
  lookingLater,
  path,
  tried,
  hasCards,
  onToggleComplete,
  onWords,
  onStep,
  onCards,
  onStop,
}: {
  s: PlanSnapshot;
  /** The step they just came back from */
  stepKey: string;
  /** They chose to look into it later instead of filling it in */
  lookingLater: boolean;
  path: string[];
  /** Steps already opened in this sitting */
  tried: string[];
  hasCards: boolean;
  onToggleComplete: (key: string, complete: boolean) => void;
  /** Whose words the wish just written down is in */
  onWords: (key: string, words: WhoseWords) => void;
  onStep: (step: NextStep) => void;
  onCards: () => void;
  onStop: () => void;
}) {
  const task = TASK[stepKey];
  const { standing, evidence } = viewTask(stepKey, s);
  const { rows, done, next } = viewPath(path, s, stepKey, tried);
  const complete = standing === "complete";
  const canMark =
    !lookingLater &&
    task.pillar !== "family_access" &&
    (complete || standing === "ready");

  const asksWhoseWords = !lookingLater && canMarkWords(stepKey, s);

  const heading = lookingLater
    ? isCaring(s)
      ? "Ask when it feels right."
      : "Look when you get a chance."
    : task.pillar === "family_access"
      ? "The invitation is on its way."
      : standing === "started"
        ? "Saved. That's a start."
        : rows.length > 1 && done === rows.length
          ? "That's everything for this round."
          : nowHelps(s).length < 2
            ? "That's a meaningful first step."
            : "This already helps.";
  const body = lookingLater
    ? "We'll bring this back in a week."
    : task.pillar === "family_access"
      ? "They can open the plan once they accept."
      : standing === "started"
        ? `It still needs ${evidence.missing}. You can finish any time.`
        : isCaring(s)
          ? `Someone else would now know ${helpsText(task, s)}.`
          : `Someone you trust would now know ${helpsText(task, s)}.`;

  return (
    <Page
      footer={
        next || hasCards ? (
          <>
            <GuideButton
              title={next ? "Keep going" : "Swipe a few more"}
              onPress={() => (next ? onStep(next) : onCards())}
            />
            <GuideButton
              title="That's enough for today"
              look="quiet"
              onPress={onStop}
            />
          </>
        ) : (
          <GuideButton title="Back to Home" onPress={onStop} />
        )
      }
    >
      <View style={styles.center}>
        <View style={styles.check}>
          <Ionicons name="checkmark" size={28} color={colors.surface} />
        </View>
        <Text
          style={[textStyles.heading, styles.centerText]}
          accessibilityRole="header"
        >
          {heading}
        </Text>
        <Text style={[styles.body, styles.centerText]}>{body}</Text>
      </View>

      {canMark && (
        <TickRow
          title={
            complete ? `${task.name}: complete` : `Mark ${task.name} complete`
          }
          detail={
            complete
              ? "Tap to reopen it."
              : "Only you decide when it's finished."
          }
          on={complete}
          onPress={() => onToggleComplete(stepKey, !complete)}
        />
      )}

      {asksWhoseWords && (
        <View style={styles.block} accessibilityRole="radiogroup">
          <Text style={[styles.listTitle, styles.gapBelow]}>
            Whose words are these?
          </Text>
          <WordsChoices s={s} stepKey={stepKey} onWords={onWords} />
        </View>
      )}

      {rows.length > 1 && (
        <View style={styles.block}>
          <View style={styles.listHead}>
            <Text style={[styles.listTitle, styles.listTitleText]}>
              {isCaring(s) ? `Next steps for ${s.name}` : "Your next steps"}
            </Text>
            <Text style={styles.count}>
              {done} of {rows.length} done
            </Text>
          </View>
          <View style={styles.list}>
            {rows.map((row, i) => {
              const settled = row.state !== "open" && row.state !== "started";
              return (
                <View
                  key={row.key}
                  style={[styles.listRow, i > 0 && styles.divided]}
                  accessible
                >
                  <View
                    style={[
                      styles.bullet,
                      row.isNext && styles.bulletNext,
                      settled && styles.bulletOn,
                    ]}
                  >
                    {settled && (
                      <Ionicons
                        name="checkmark"
                        size={13}
                        color={colors.surface}
                      />
                    )}
                  </View>
                  <Text style={[styles.listName, row.isNext && styles.strong]}>
                    {TASK[row.key].name}
                  </Text>
                  <Text style={[styles.count, row.isNext && styles.strong]}>
                    {row.isNext ? "Next" : stepLabel(row.state, s)}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      )}

      {next && (
        <View style={styles.block}>
          <StepCard step={next} s={s} />
        </View>
      )}
    </Page>
  );
}

// ── Whose words a wish is in ────────────────────────────────────────────────

function WordsChoices({
  s,
  stepKey,
  onWords,
}: {
  s: PlanSnapshot;
  stepKey: string;
  onWords: (key: string, words: WhoseWords) => void;
}) {
  // Never filled in for them: a guess must not be passed on as someone's words.
  const words = whoseWords(stepKey, s);
  return (
    <View style={styles.stack}>
      <ChoiceRow
        title={`${atStart(s.name)}'s own words or choices`}
        on={words === "theirs"}
        onPress={() => onWords(stepKey, "theirs")}
      />
      <ChoiceRow
        title="My best understanding"
        on={words === "understood"}
        onPress={() => onWords(stepKey, "understood")}
      />
    </View>
  );
}

/** The same question on its own, from the whole plan page. */
export function WordsScreen({
  s,
  stepKey,
  onWords,
  onDone,
}: {
  s: PlanSnapshot;
  stepKey: string;
  onWords: (key: string, words: WhoseWords) => void;
  onDone: () => void;
}) {
  return (
    <Page footer={<GuideButton title="Done" onPress={onDone} />}>
      <Text style={styles.overline}>{TASK[stepKey].name}</Text>
      <Text style={textStyles.heading} accessibilityRole="header">
        Whose words are these?
      </Text>
      <Text style={textStyles.lead}>
        It helps family tell a stated wish from a best guess.
      </Text>
      <View accessibilityRole="radiogroup">
        <WordsChoices s={s} stepKey={stepKey} onWords={onWords} />
      </View>
    </Page>
  );
}

// ── "Not sure" on your own plan ─────────────────────────────────────────────

export function LookScreen({
  stepKey,
  onFound,
  onLater,
}: {
  stepKey: string;
  onFound: () => void;
  onLater: () => void;
}) {
  return (
    <Page
      footer={
        <>
          <GuideButton title="I found it. Write it down" onPress={onFound} />
          <GuideButton title="I'll look later" look="quiet" onPress={onLater} />
        </>
      }
    >
      <Text style={styles.overline}>{TASK[stepKey].name}</Text>
      <Text style={textStyles.heading} accessibilityRole="header">
        Take a quick look
      </Text>
      <Text style={textStyles.lead}>
        A drawer, a recent bill or your email is often enough to find out.
      </Text>
    </Page>
  );
}

// ── "Not sure" on someone else's plan ───────────────────────────────────────

export function AskScreen({
  stepKey,
  name,
  onTalked,
  onLater,
}: {
  stepKey: string;
  name: string;
  onTalked: () => void;
  onLater: () => void;
}) {
  return (
    <Page
      footer={
        <>
          <GuideButton title="We talked. Write it down" onPress={onTalked} />
          <GuideButton title="I'll ask soon" look="quiet" onPress={onLater} />
        </>
      }
    >
      <Text style={styles.overline}>{TASK[stepKey].name}</Text>
      <Text style={textStyles.heading} accessibilityRole="header">
        Bring it up with {name}
      </Text>
      <Text style={textStyles.lead}>
        Short and ordinary works best. Change the words however you like.
      </Text>
      <View style={styles.panel}>
        <Text style={styles.overline}>One way to say it</Text>
        <Text style={styles.quote}>
          {"\u201C"}
          {askWords(stepKey, name)}
          {"\u201D"}
        </Text>
      </View>
      <Text style={[styles.body, styles.block]}>
        If {name} can{"\u2019"}t talk about it, someone close to them may know.
      </Text>
    </Page>
  );
}

// ── What's already saved ────────────────────────────────────────────────────

export function CheckScreen({
  s,
  onReopen,
  onContinue,
  onLater,
}: {
  s: PlanSnapshot;
  onReopen: (key: string) => void;
  onContinue: (markComplete: string[]) => void;
  onLater: () => void;
}) {
  const [left, setLeft] = useState<string[]>([]);
  const ready = readyToComplete(s);
  const marking = ready.filter((key) => !left.includes(key));
  const started = viewPlan(s).filter((v) => v.standing === "started");
  const odd = conflicts(s);

  return (
    <Page
      footer={
        <>
          <GuideButton
            title={
              marking.length > 0
                ? `Mark ${marking.length} complete and continue`
                : "Continue"
            }
            onPress={() => onContinue(marking)}
          />
          <GuideButton title="Not now" look="quiet" onPress={onLater} />
        </>
      }
    >
      <Text style={textStyles.heading} accessibilityRole="header">
        {isCaring(s)
          ? "A good start is already here."
          : "You've already done more than you think."}
      </Text>
      <Text style={textStyles.lead}>
        We looked at what&apos;s saved here, on your phone only, so we
        won&apos;t ask twice.
      </Text>

      {ready.length > 0 && (
        <View style={styles.block}>
          <Text style={styles.listTitle}>These look ready</Text>
          <Text style={[styles.body, styles.gapBelow]}>
            Someone could use them today. Mark them complete?
          </Text>
          <View style={styles.stack}>
            {ready.map((key) => (
              <TickRow
                key={key}
                title={TASK[key].name}
                on={!left.includes(key)}
                onPress={() =>
                  setLeft((now) =>
                    now.includes(key)
                      ? now.filter((k) => k !== key)
                      : [...now, key],
                  )
                }
              />
            ))}
          </View>
        </View>
      )}

      {started.length > 0 && (
        <View style={[styles.block, styles.panel]}>
          <Text style={styles.listTitle}>Almost there</Text>
          {started.map((v) => (
            <Text key={v.task.key} style={styles.body}>
              {v.task.name}: still needs {v.evidence.missing}
            </Text>
          ))}
        </View>
      )}

      {odd.length > 0 && (
        <View style={[styles.block, styles.panel]}>
          <Text style={styles.listTitle}>Worth a second look</Text>
          {odd.map((v) => (
            <View key={v.task.key}>
              <Text style={styles.body}>
                {v.task.name}:{" "}
                {v.flag === "complete_but_empty"
                  ? "marked complete, but nothing is saved."
                  : "set to doesn't apply, but something is saved."}
              </Text>
              <Pressable
                onPress={() => onReopen(v.task.key)}
                accessibilityRole="button"
                accessibilityLabel={`Reopen ${v.task.name}`}
                style={styles.reopen}
              >
                <Text style={styles.reopenText}>Reopen it</Text>
              </Pressable>
            </View>
          ))}
        </View>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", marginBottom: spacing.md },
  centerText: { textAlign: "center" },
  body: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.titleSmall,
    lineHeight: typography.sizes.titleSmall * 1.45,
    color: colors.textSecondary,
  },
  overline: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  gapBelow: { marginBottom: spacing.sm + 4 },
  stepCard: { borderRadius: borderRadius.xl, padding: 20 },
  over: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.bodySmall,
    marginBottom: spacing.xs + 2,
  },
  stepTitle: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.titleLarge,
    color: colors.textPrimary,
    marginBottom: spacing.xs + 2,
  },
  startButton: { marginTop: spacing.md },
  subheading: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.titleSmall,
    color: colors.textPrimary,
    marginTop: spacing.lg,
  },
  option: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm + 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  optionPressed: { opacity: 0.6 },
  optionText: {
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textPrimary,
  },
  check: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.success,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  block: { marginTop: spacing.md },
  stack: { gap: spacing.sm },
  panel: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    gap: spacing.xs,
  },
  listHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    marginBottom: spacing.sm,
  },
  listTitleText: { flexShrink: 1 },
  quote: {
    fontFamily: typography.fontFamily.serif,
    fontSize: 17,
    lineHeight: 17 * 1.65,
    color: colors.textPrimary,
  },
  listTitle: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.body,
    color: colors.textPrimary,
  },
  count: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
  },
  list: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.lg,
    paddingHorizontal: spacing.md,
  },
  listRow: {
    paddingVertical: spacing.sm,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm + 4,
  },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  bullet: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: colors.controlTrackOff,
    alignItems: "center",
    justifyContent: "center",
  },
  bulletNext: { borderColor: colors.primaryStrong },
  bulletOn: {
    backgroundColor: colors.primaryStrong,
    borderColor: colors.primaryStrong,
  },
  listName: {
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.titleSmall,
    color: colors.textPrimary,
  },
  strong: {
    fontFamily: typography.fontFamily.semibold,
    color: colors.textPrimary,
  },
  reopen: { minHeight: 44, justifyContent: "center" },
  reopenText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.titleSmall,
    color: colors.primaryStrong,
  },
});
