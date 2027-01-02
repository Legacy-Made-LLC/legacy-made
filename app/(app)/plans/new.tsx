/**
 * Add a person - Create a plan for someone the user is helping
 *
 * Asks who the plan is for (PlanSubjectForm), then for one acknowledgment
 * before the plan is created. On success the new plan opens, and a gentle
 * follow-up asks who else should be able to see it (InviteFamilyPrompt).
 *
 * The Plans tab only sends the user here when the account has room for
 * another plan. The server still has the final say, so a "limit reached"
 * answer is handled here too: the upgrade for a Free account, a plain note
 * for a subscriber.
 */

import { useUser } from "@clerk/expo";
import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PlanSubjectForm } from "@/components/plans/PlanSubjectForm";
import { Button } from "@/components/ui/Button";
import { KeyboardDoneButton } from "@/components/ui/KeyboardDoneButton";
import { colors, spacing, typography } from "@/constants/theme";
import { useCreatePlanMutation } from "@/hooks/queries";
import { useInviteFamilyPrompt } from "@/hooks/useInviteFamilyPrompt";
import { usePlanLimit } from "@/hooks/usePlanLimit";
import { usePlanSwitching } from "@/hooks/usePlanSwitching";
import { isQuotaExceededFor } from "@/lib/entitlementHelpers";
import { logger } from "@/lib/logger";
import {
  EMPTY_PLAN_SUBJECT,
  isPlanSubjectValid,
  planDetailsErrorMessage,
  toPlanSubjectInput,
  validatePlanSubject,
  type PlanSubjectValues,
} from "@/lib/planSubject";

/** A message shown just above the button. */
interface SubmitNotice {
  message: string;
  /** True for a problem to fix or retry; false for a plain note */
  isError: boolean;
}

export default function NewPlanScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useUser();
  // "Their email" can't be the user's own address.
  const ownEmail = user?.primaryEmailAddress?.emailAddress ?? null;
  const { canAdd, showLimit } = usePlanLimit();
  const { switchToOwnedPlan } = usePlanSwitching();
  const { requestInvitePrompt } = useInviteFamilyPrompt();
  const createPlanMutation = useCreatePlanMutation();
  const createPlan = createPlanMutation.mutateAsync;
  const isCreating = createPlanMutation.isPending;

  const [values, setValues] = useState<PlanSubjectValues>(EMPTY_PLAN_SUBJECT);
  const [isAcknowledged, setIsAcknowledged] = useState(false);
  const [hasTriedToSubmit, setHasTriedToSubmit] = useState(false);
  const [submitNotice, setSubmitNotice] = useState<SubmitNotice | null>(null);
  // Stays true after the plan is created, while the app moves to it.
  const [isOpeningNewPlan, setIsOpeningNewPlan] = useState(false);

  const isBusy = isCreating || isOpeningNewPlan;
  const firstName = values.firstName.trim();
  // How the user refers to the person: "Mom" if given, else their first name.
  const subjectName = values.calledName.trim() || firstName;
  // Shown beside the checkbox and read out as its label.
  const acknowledgmentText = `I’m creating this plan to help ${firstName || "this person"}, with their knowledge or on their behalf.`;
  const isAcknowledgmentMissing = hasTriedToSubmit && !isAcknowledged;

  /**
   * The account has every plan it includes: the paywall or a plain note.
   * @param refusedWith what the create request threw, when the server
   *   refused it; the note then uses the server's numbers
   */
  const showPlanLimit = (refusedWith?: unknown) => {
    showLimit((note) => setSubmitNotice({ message: note, isError: false }), {
      subjectName: subjectName || undefined,
      refusedWith,
    });
  };

  const handleChange = (next: PlanSubjectValues) => {
    setValues(next);
    // The fields show what's still wrong; the line below would be out of date
    if (submitNotice?.isError) setSubmitNotice(null);
  };

  const handleSubmit = async () => {
    setHasTriedToSubmit(true);
    setSubmitNotice(null);

    // 1. Everything typed has to be valid, and the box ticked.
    if (!isPlanSubjectValid(validatePlanSubject(values, ownEmail))) {
      setSubmitNotice({
        message: "Please take another look at the details above.",
        isError: true,
      });
      return;
    }
    if (!isAcknowledged) return;

    // 2. No room for another plan: don't send the request.
    if (!canAdd) {
      showPlanLimit();
      return;
    }

    // 3. Create the plan, remember to ask about family, and open it.
    try {
      const plan = await createPlan({
        planType: "dependent",
        ...toPlanSubjectInput(values),
      });
      setIsOpeningNewPlan(true);
      requestInvitePrompt(plan.id);
      switchToOwnedPlan(plan);
    } catch (error) {
      if (isQuotaExceededFor(error, "family_profiles")) {
        logger.info("Plan limit reached while adding a plan for someone");
        showPlanLimit(error);
        return;
      }
      logger.error("Couldn't add a plan for someone", error);
      setSubmitNotice({
        message: planDetailsErrorMessage(
          error,
          "We couldn’t add this plan just now. Please try again in a moment.",
        ),
        isError: true,
      });
    }
  };

  return (
    <>
      <KeyboardAwareScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.xl },
        ]}
        bottomOffset={50}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.intro}>
          Tell us a little about the person you’re helping. You can change any
          of this later.
        </Text>

        <PlanSubjectForm
          values={values}
          onChange={handleChange}
          showAllErrors={hasTriedToSubmit}
          disabled={isBusy}
          ownEmail={ownEmail}
        />

        {/* Acknowledgment: has to be ticked before the plan is created */}
        <Pressable
          onPress={() => setIsAcknowledged((isTicked) => !isTicked)}
          disabled={isBusy}
          style={styles.acknowledgment}
          accessibilityRole="checkbox"
          accessibilityLabel={acknowledgmentText}
          accessibilityState={{ checked: isAcknowledged, disabled: isBusy }}
        >
          <View
            style={[
              styles.checkbox,
              isAcknowledged && styles.checkboxChecked,
              isAcknowledgmentMissing && styles.checkboxMissing,
            ]}
          >
            {isAcknowledged && (
              <Ionicons name="checkmark" size={16} color={colors.surface} />
            )}
          </View>
          <Text style={styles.acknowledgmentText}>{acknowledgmentText}</Text>
        </Pressable>
        {isAcknowledgmentMissing && (
          <Text style={styles.fieldMessage} accessibilityLiveRegion="polite">
            Please check the box above to continue.
          </Text>
        )}

        {submitNotice && (
          <Text
            style={[styles.notice, submitNotice.isError && styles.noticeError]}
            accessibilityLiveRegion="polite"
          >
            {submitNotice.message}
          </Text>
        )}

        <Button
          title="Add this plan"
          onPress={handleSubmit}
          loading={isBusy}
          style={styles.submitButton}
        />
      </KeyboardAwareScrollView>
      <KeyboardDoneButton accentColor={colors.primary} />
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  intro: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
    textAlign: "center",
    lineHeight: typography.sizes.body * typography.lineHeights.relaxed,
    marginBottom: spacing.xl,
  },
  acknowledgment: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    minHeight: 44,
    paddingVertical: spacing.sm,
    marginTop: spacing.md,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: "center",
    alignItems: "center",
  },
  checkboxChecked: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  checkboxMissing: {
    borderColor: colors.error,
  },
  acknowledgmentText: {
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textPrimary,
    lineHeight: typography.sizes.body * typography.lineHeights.normal,
  },
  fieldMessage: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.caption,
    color: colors.error,
    marginTop: spacing.xs,
  },
  notice: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    textAlign: "center",
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.relaxed,
    marginTop: spacing.md,
  },
  noticeError: {
    color: colors.error,
  },
  submitButton: {
    marginTop: spacing.lg,
  },
});
