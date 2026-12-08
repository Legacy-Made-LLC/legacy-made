/**
 * QuotaReachedNotice - Shown in place of a new item's form when the plan has
 * used all of a quota (e.g. a Free user's 3 wishes).
 *
 * Gating before the user starts writing means nothing they type is lost to a
 * save the API would refuse. Items already saved stay editable; only new ones
 * are held back.
 */

import { useRouter } from "expo-router";
import React from "react";
import { StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/ui/EmptyState";
import { colors, spacing } from "@/constants/theme";
import { usePlan } from "@/data/PlanProvider";
import { useUpgradePrompt } from "@/data/UpgradePromptContext";

interface QuotaReachedNoticeProps {
  /** Heading, e.g. "Your free plan includes 3 wishes" */
  title: string;
  /** Explanation shown to the plan owner */
  description: string;
  /** RC Targeting placement for the paywall, e.g. "wishes_limit_reached" */
  placement: string;
  /** Pillar accent for the icon and button */
  accentColor: string;
}

export function QuotaReachedNotice({
  title,
  description,
  placement,
  accentColor,
}: QuotaReachedNoticeProps) {
  const router = useRouter();
  const { showUpgradePrompt } = useUpgradePrompt();
  const { isViewingSharedPlan, sharedPlanInfo } = usePlan();

  // A trusted contact can't buy the owner's plan, so point them to the owner.
  if (isViewingSharedPlan) {
    return (
      <View style={styles.container}>
        <EmptyState
          icon="hourglass-outline"
          iconColor={accentColor}
          title="This plan is full"
          description={`This plan has reached its limit. Contact ${sharedPlanInfo?.ownerFirstName ?? "the plan owner"} for more information.`}
          buttonTitle="Go back"
          buttonColor={accentColor}
          onButtonPress={() => router.back()}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <EmptyState
        icon="sparkles-outline"
        iconColor={accentColor}
        title={title}
        description={description}
        buttonTitle="See plans"
        buttonColor={accentColor}
        onButtonPress={() => showUpgradePrompt({ placement })}
        secondaryActionLabel="Not now"
        onSecondaryAction={() => router.back()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "center",
    backgroundColor: colors.background,
    padding: spacing.xl,
  },
});
