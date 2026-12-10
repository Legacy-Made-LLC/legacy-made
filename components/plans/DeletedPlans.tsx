/**
 * DeletedPlans - The plans the user deleted that can still be restored
 *
 * A quiet section at the end of the Plans list. Each plan shows how long it
 * can still be restored, and a Restore button. Nothing is shown while the
 * account has no deleted plan.
 *
 * Restoring puts the plan back in the list above; it isn't opened.
 */

import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import type { DeletedPlan } from "@/api/types";
import { PlanAvatar } from "@/components/plans/PlanAvatar";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { colors, spacing, typography } from "@/constants/theme";
import { useDeletedPlansQuery, useRestorePlanMutation } from "@/hooks/queries";
import { usePlanLimit } from "@/hooks/usePlanLimit";
import { logger } from "@/lib/logger";
import {
  describeRestoreAction,
  describeRestoreDeadline,
  describeRestoreError,
} from "@/lib/planDeletion";
import {
  getInitial,
  getOwnedPlanAccent,
  getOwnedPlanName,
} from "@/lib/planDisplay";

/** A message under one deleted plan. */
interface RestoreNotice {
  planId: string;
  message: string;
  /** False for the plan limit, which is a fact and not a failure */
  isError: boolean;
}

export function DeletedPlans() {
  const { data: deletedPlans } = useDeletedPlansQuery();
  const restoreMutation = useRestorePlanMutation();
  const restorePlan = restoreMutation.mutateAsync;
  const { canAdd, showLimit } = usePlanLimit();

  const [restoringPlanId, setRestoringPlanId] = useState<string | null>(null);
  const [notice, setNotice] = useState<RestoreNotice | null>(null);

  if (!deletedPlans || deletedPlans.length === 0) return null;

  const handleRestore = async (plan: DeletedPlan) => {
    setNotice(null);

    // The paywall when upgrading would make room, otherwise a plain note
    // under the plan. A refusal from the server brings its own numbers.
    const showPlanLimit = (refusedWith?: unknown) =>
      showLimit(
        (note) =>
          setNotice({
            planId: plan.id,
            message: `${note} Restoring a plan needs room for it.`,
            isError: false,
          }),
        { refusedWith },
      );
    if (!canAdd) {
      showPlanLimit();
      return;
    }

    setRestoringPlanId(plan.id);
    try {
      await restorePlan(plan.id);
    } catch (error) {
      const failure = describeRestoreError(error);
      if (failure.kind === "plan-limit") {
        // The server has the final say on the limit (e.g. a plan was added
        // on another device).
        logger.info("Plan limit reached while restoring a plan");
        showPlanLimit(error);
        return;
      }
      logger.error("Couldn't restore a deleted plan", error, {
        planId: plan.id,
      });
      setNotice({ planId: plan.id, message: failure.message, isError: true });
    } finally {
      setRestoringPlanId(null);
    }
  };

  return (
    <View style={styles.section}>
      <Text style={styles.sectionLabel}>Recently deleted</Text>
      {deletedPlans.map((plan) => {
        const name = getOwnedPlanName(plan);
        const deadline = describeRestoreDeadline(plan);
        return (
          <View key={plan.id} style={styles.item}>
            <Card style={styles.card}>
              <View style={styles.row}>
                <PlanAvatar
                  initial={getInitial(plan.forName)}
                  accent={getOwnedPlanAccent(plan)}
                />
                <View
                  style={styles.info}
                  accessible
                  accessibilityLabel={`${name}, deleted. ${deadline}`}
                >
                  <Text style={styles.name} numberOfLines={1}>
                    {name}
                  </Text>
                  <Text style={styles.detail}>{deadline}</Text>
                </View>
              </View>
              <Button
                title="Restore"
                variant="secondary"
                onPress={() => handleRestore(plan)}
                loading={restoringPlanId === plan.id}
                // One restore at a time: each changes the plan count the
                // next is judged on.
                disabled={
                  restoringPlanId !== null && restoringPlanId !== plan.id
                }
                accessibilityLabel={describeRestoreAction(plan)}
                style={styles.restoreButton}
              />
            </Card>
            {notice?.planId === plan.id && (
              <Text
                style={[styles.notice, notice.isError && styles.noticeError]}
                accessibilityLiveRegion="polite"
              >
                {notice.message}
              </Text>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginTop: spacing.xl,
  },
  sectionLabel: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.label,
    color: colors.textTertiary,
    letterSpacing: 1,
    textTransform: "uppercase",
    marginBottom: spacing.md,
  },
  item: {
    marginBottom: spacing.md,
  },
  card: {
    gap: spacing.md,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  info: {
    flex: 1,
  },
  name: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.titleMedium,
    color: colors.textPrimary,
  },
  detail: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    marginTop: 2,
  },
  restoreButton: {
    alignSelf: "stretch",
  },
  notice: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.relaxed,
    marginTop: spacing.xs,
  },
  noticeError: {
    color: colors.error,
  },
});
