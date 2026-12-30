/**
 * The one guided card on Home. It takes the place of the "Continue where you
 * left off" card and the quick actions on any plan the person can edit.
 *
 * If anything it needs can't load, it shows today's card instead.
 */

import { useAuth } from "@clerk/expo";
import { Ionicons } from "@expo/vector-icons";
import { type Href, useRouter } from "expo-router";
import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { borderRadius, colors, spacing, typography } from "@/constants/theme";
import { useGuideMemory } from "@/hooks/guidance/useGuideMemory";
import { useGuidePlan } from "@/hooks/guidance/useGuidePlan";
import { useRefreshOnReturn } from "@/hooks/guidance/useRefreshOnReturn";
import { useStepOpener } from "@/hooks/guidance/useStepOpener";
import { TASK } from "@/lib/guidance/catalog";
import { homeCard, isCaring, nextDeck, nowHelps } from "@/lib/guidance/engine";
import { viewPath } from "@/lib/guidance/path";
import { homeWords, roomNote, stepWords } from "@/lib/guidance/words";
import { GuideButton, PILLAR_LOOK } from "./ui";

const MOST_SHOWN = 4;

export function GuideHomeCard({ fallback }: { fallback: React.ReactNode }) {
  const router = useRouter();
  const { userId } = useAuth();
  const { status, snapshot: s, refreshItems } = useGuidePlan();
  const { path, setPath, reviewed } = useGuideMemory();
  const openStep = useStepOpener();

  useRefreshOnReturn(refreshItems);

  if (status === "error") return <>{fallback}</>;
  if (status === "loading") return null;

  const card = homeCard(s, { reviewed, viewer: userId ?? undefined });
  const words = homeWords(card, s);
  if (!words) return <>{fallback}</>;

  const view = viewPath(path, s);
  const isBetweenSteps =
    card.kind === "step" || card.kind === "finish" || card.kind === "next_deck";
  const onPath =
    view.next && view.done > 0 && isBetweenSteps ? view.next : null;
  const step =
    onPath ??
    (card.kind === "step" || card.kind === "finish" ? card.step : null);
  const shown = onPath
    ? {
        over: `${view.done} of ${view.rows.length} steps done${onPath.needsRoom ? `. Next: ${roomNote(s).toLowerCase()}` : ""}`,
        title: `Next: ${stepWords(onPath, s).title}`,
        body: stepWords(onPath, s).why,
        cta: "Keep going",
      }
    : words;

  const look = PILLAR_LOOK[step ? TASK[step.key].pillar : "important_info"];
  const helps = nowHelps(s);

  const go = () => {
    if (step) openStep(step, s, { path, setPath });
    else if (card.kind === "review") router.push("/guide?go=check" as Href);
    else if (card.kind === "check_in") router.push("/guide?go=checkin" as Href);
    else router.push("/guide?go=cards" as Href);
  };

  return (
    <>
      <View style={[styles.card, { backgroundColor: look.tint }]}>
        <Text style={[styles.over, { color: look.dark }]}>{shown.over}</Text>
        <Text style={styles.title} accessibilityRole="header">
          {shown.title}
        </Text>
        <Text style={styles.body}>{shown.body}</Text>
        {shown.cta !== "" && (
          <View style={styles.row}>
            <GuideButton title={shown.cta} onPress={go} style={styles.cta} />
            {(step || card.kind === "check_in") && nextDeck(s) && (
              <GuideButton
                title="Swipe a few more"
                look="quiet"
                onPress={() => router.push("/guide?go=cards" as Href)}
                style={styles.more}
              />
            )}
          </View>
        )}
      </View>

      <GuideButton
        title="See the whole plan"
        look="outline"
        onPress={() => router.push("/guide/plan" as Href)}
        style={styles.whole}
      />

      {helps.length > 0 && (
        <View style={styles.helps}>
          <Text style={styles.helpsTitle}>
            {isCaring(s)
              ? `The people around ${s.name} would now know`
              : "The people you trust would now know"}
          </Text>
          {helps.slice(0, MOST_SHOWN).map((text) => (
            <View key={text} style={styles.help}>
              <Ionicons
                name="checkmark"
                size={16}
                color={colors.primaryStrong}
              />
              <Text style={styles.helpText}>{text}</Text>
            </View>
          ))}
          {helps.length > MOST_SHOWN && (
            <Text style={styles.moreHelps}>
              And {helps.length - MOST_SHOWN} more
            </Text>
          )}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: borderRadius.xl,
    padding: 20,
    marginBottom: spacing.md,
  },
  over: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.bodySmall,
    marginBottom: spacing.xs + 2,
  },
  title: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.titleLarge,
    color: colors.textPrimary,
    marginBottom: spacing.xs + 2,
  },
  body: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.titleSmall,
    lineHeight: typography.sizes.titleSmall * 1.45,
    color: colors.textSecondary,
  },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.sm,
    marginTop: spacing.md,
  },
  whole: { borderColor: colors.border, marginBottom: spacing.md },
  cta: { minHeight: 46 },
  more: { minHeight: 46, paddingHorizontal: spacing.sm },
  helps: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.xl,
    padding: 20,
    marginBottom: spacing.lg,
  },
  helpsTitle: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.body,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  help: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm + 2,
    paddingVertical: spacing.xs,
  },
  helpText: {
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.titleSmall,
    color: colors.textPrimary,
  },
  moreHelps: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    marginTop: spacing.xs,
  },
});
