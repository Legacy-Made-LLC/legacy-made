/**
 * DeletedPlans - The plans the user deleted that can still be restored
 *
 * A quiet section at the end of the Plans list. Each plan shows how long it
 * can still be restored, and a Restore button. Nothing is shown while the
 * account has no deleted plan.
 *
 * Restoring puts the plan back in the list above; it isn't opened.
 */

import { useUser } from "@clerk/expo";
import { useFocusEffect } from "@react-navigation/native";
import React, { useCallback, useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, Text, View } from "react-native";

import type { DeletedPlan } from "@/api/types";
import { PlanAvatar } from "@/components/plans/PlanAvatar";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { colors, spacing, typography } from "@/constants/theme";
import { usePlan } from "@/data/PlanProvider";
import { useDeletedPlansQuery, useRestorePlanMutation } from "@/hooks/queries";
import { usePlanLimit } from "@/hooks/usePlanLimit";
import { logger } from "@/lib/logger";
import {
  describeRestoreAction,
  canStillBeRestored,
  describeRestoreDeadline,
  describeRestoreError,
  describeRestored,
  isOwnPlanInTheWay,
  OWN_PLAN_IN_THE_WAY_NOTE,
  RESTORE_NEEDS_ROOM_NOTE,
} from "@/lib/planDeletion";
import {
  getInitial,
  getOwnedPlanAccent,
  getOwnedPlanName,
  getStewardSubjectName,
} from "@/lib/planDisplay";

/**
 * What the section says about the last restore.
 *
 * It sits under the plan it is about while that plan is listed. A plan that
 * has left the list (restored, or gone for good) can't hold it, so then it
 * sits at the top of the section.
 */
interface RestoreNotice {
  planId: string;
  message: string;
  /** False for good news and for the plan limit, which isn't a failure */
  isError: boolean;
  /**
   * True when it only says to make room, by this device's own count. It
   * is hidden once that count shows room again.
   */
  isAboutRoom?: boolean;
}

export function DeletedPlans() {
  const {
    data: deletedPlans,
    isError: didListFail,
    isFetching: isLoadingList,
    refetch: reloadList,
  } = useDeletedPlansQuery();
  const restoreMutation = useRestorePlanMutation();
  const restorePlan = restoreMutation.mutateAsync;
  const { canAdd, showLimit } = usePlanLimit();
  const { selfPlan } = usePlan();
  const { user } = useUser();

  const [restoringPlanId, setRestoringPlanId] = useState<string | null>(null);
  // Set as soon as Restore is pressed, before the next render disables the
  // buttons: a second press in the same moment must not send a second
  // request.
  const isRestoringRef = useRef(false);
  const [notice, setNotice] = useState<RestoreNotice | null>(null);

  // The notice is about what the person just did; it doesn't wait for them
  // when they leave the Plans list and come back.
  useFocusEffect(useCallback(() => () => setNotice(null), []));

  const handleRestore = async (plan: DeletedPlan) => {
    if (isRestoringRef.current) return;
    setNotice(null);

    // The person's own plan, while they have a newer one of their own.
    // Said before the plan limit: making room wouldn't bring it back.
    if (isOwnPlanInTheWay(plan, selfPlan)) {
      setNotice({
        planId: plan.id,
        message: OWN_PLAN_IN_THE_WAY_NOTE,
        isError: true,
      });
      return;
    }

    // The paywall when upgrading would make room, otherwise a plain note
    // under the plan.
    // - Without a refusal, the Plans list already says the account's plans
    //   are all in use, just above this section: only what to do is added.
    // - A refusal from the server brings its own numbers, so its sentence
    //   is shown in full.
    const showPlanLimit = (refusedWith?: unknown) =>
      showLimit(
        (note) =>
          setNotice({
            planId: plan.id,
            message:
              refusedWith === undefined
                ? RESTORE_NEEDS_ROOM_NOTE
                : `${note} ${RESTORE_NEEDS_ROOM_NOTE}`,
            isError: false,
            // A refusal from the server stays: this device may still
            // count room the account doesn't have.
            isAboutRoom: refusedWith === undefined,
          }),
        { subjectName: getStewardSubjectName(plan) ?? undefined, refusedWith },
      );
    if (!canAdd) {
      showPlanLimit();
      return;
    }

    isRestoringRef.current = true;
    setRestoringPlanId(plan.id);
    try {
      const restoredPlan = await restorePlan(plan.id);
      // The plan's card is gone from here and back in the list above,
      // which may be off screen: say so, also to a screen reader.
      const message = describeRestored(restoredPlan);
      setNotice({ planId: plan.id, message, isError: false });
      AccessibilityInfo.announceForAccessibility(message);
    } catch (error) {
      const failure = describeRestoreError(error, plan);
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
      isRestoringRef.current = false;
      setRestoringPlanId(null);
    }
  };

  const renderNotice = (shown: RestoreNotice) => (
    <Text
      style={[styles.notice, shown.isError && styles.noticeError]}
      accessibilityLiveRegion="polite"
    >
      {shown.message}
    </Text>
  );

  const plans = deletedPlans ?? [];
  // The list never loaded. Someone who has just deleted a plan would be
  // left with no way back, so say so and offer another try.
  const couldNotLoad = didListFail && deletedPlans === undefined;
  // "Delete another plan first", said from this device's own count, goes
  // once the account has room again (a plan deleted, or a purchase), as
  // the limit sentence above it does.
  const shownNotice = notice?.isAboutRoom && canAdd ? null : notice;
  const sectionNotice =
    shownNotice && !plans.some((plan) => plan.id === shownNotice.planId)
      ? shownNotice
      : null;

  if (plans.length === 0 && !sectionNotice && !couldNotLoad) return null;

  const now = new Date();
  const userInitial = getInitial(user?.firstName);

  return (
    <View style={styles.section}>
      {(plans.length > 0 || couldNotLoad) && (
        <Text style={styles.sectionLabel}>Recently deleted</Text>
      )}
      {sectionNotice && (
        <View style={styles.item}>{renderNotice(sectionNotice)}</View>
      )}
      {couldNotLoad && (
        <View style={styles.item}>
          <Text style={styles.notice}>
            We couldn’t load your recently deleted plans.
          </Text>
          <Button
            title="Try again"
            variant="secondary"
            onPress={() => {
              reloadList();
            }}
            loading={isLoadingList}
            style={styles.retryButton}
          />
        </View>
      )}
      {plans.map((plan) => {
        const name = getOwnedPlanName(plan);
        const deadline = describeRestoreDeadline(plan, now);
        return (
          <View key={plan.id} style={styles.item}>
            <Card style={styles.card}>
              <View style={styles.row}>
                <PlanAvatar
                  initial={
                    plan.planType === "self"
                      ? userInitial
                      : getInitial(plan.forName)
                  }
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
                // - Not once the 30 days have ended: the plan is only
                //   waiting to be removed.
                // - One restore at a time: each changes the plan count the
                //   next is judged on.
                disabled={
                  !canStillBeRestored(plan, now) ||
                  (restoringPlanId !== null && restoringPlanId !== plan.id)
                }
                accessibilityLabel={describeRestoreAction(plan)}
                style={styles.restoreButton}
              />
            </Card>
            {shownNotice?.planId === plan.id && renderNotice(shownNotice)}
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
  retryButton: {
    alignSelf: "flex-start",
    marginTop: spacing.sm,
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
