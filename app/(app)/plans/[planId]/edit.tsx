/**
 * Edit plan - Change a plan's name and who it is for
 *
 * - Any owned plan: an optional name. When set it replaces the whole default
 *   name ("Linda's plan"); clearing it brings the default back.
 * - A managed plan: also the details of the person it is for.
 *
 * Saving goes back to plan detail. Nothing here opens or switches plans.
 */

import { useUser } from "@clerk/expo";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ApiClientError } from "@/api/errors";
import type { Plan, UpdatePlanRequest } from "@/api/types";
import { PlanSubjectForm } from "@/components/plans/PlanSubjectForm";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { KeyboardDoneButton } from "@/components/ui/KeyboardDoneButton";
import { SkeletonCard } from "@/components/ui/SkeletonCard";
import { colors, spacing, typography } from "@/constants/theme";
import { usePlan } from "@/data/PlanProvider";
import { useUpdatePlanMutation } from "@/hooks/queries";
import { logger } from "@/lib/logger";
import { OWN_PLAN_NAME, possessive } from "@/lib/planDisplay";
import {
  PLAN_FIELD_MAX_LENGTHS,
  isPlanSubjectValid,
  planDetailsErrorMessage,
  planSubjectValuesFrom,
  tidyOptionalName,
  toPlanSubjectInput,
  validateOptionalName,
  validatePlanSubject,
  type PlanSubjectValues,
} from "@/lib/planSubject";

export default function EditPlanScreen() {
  const { planId } = useLocalSearchParams<{ planId: string }>();
  const { ownedPlans, isLoading } = usePlan();
  const plan = ownedPlans.find((candidate) => candidate.id === planId) ?? null;

  if (!plan) {
    return (
      <View style={[styles.container, styles.content]}>
        {isLoading ? (
          <SkeletonCard />
        ) : (
          <Text style={styles.intro}>This plan isn’t available anymore.</Text>
        )}
      </View>
    );
  }

  // Keyed by plan so the form starts from that plan's saved values.
  return <EditPlanForm key={plan.id} plan={plan} />;
}

/** The form itself; starts from the plan's saved values. */
function EditPlanForm({ plan }: { plan: Plan }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useUser();
  // "Their email" can't be the user's own address.
  const ownEmail = user?.primaryEmailAddress?.emailAddress ?? null;
  const updatePlanMutation = useUpdatePlanMutation();
  const updatePlan = updatePlanMutation.mutateAsync;
  const isSaving = updatePlanMutation.isPending;
  const isManaged = plan.planType === "dependent";

  const [nickname, setNickname] = useState(plan.nickname ?? "");
  const [subject, setSubject] = useState<PlanSubjectValues>(() =>
    planSubjectValuesFrom(plan),
  );
  const [hasVisitedNickname, setHasVisitedNickname] = useState(false);
  const [hasTriedToSave, setHasTriedToSave] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // The name the plan goes by when the field is left blank.
  const typedFirstName = subject.firstName.trim();
  const defaultName =
    isManaged && typedFirstName
      ? `${possessive(typedFirstName)} plan`
      : OWN_PLAN_NAME;

  const nicknameError = validateOptionalName(
    nickname,
    PLAN_FIELD_MAX_LENGTHS.nickname,
  );
  const isSubjectValid =
    !isManaged || isPlanSubjectValid(validatePlanSubject(subject, ownEmail));

  const handleSave = async () => {
    setHasTriedToSave(true);
    setSaveError(null);

    if (nicknameError || !isSubjectValid) {
      setSaveError("Please take another look at the details above.");
      return;
    }

    // A blank name is sent as null, which restores the default name.
    const data: UpdatePlanRequest = {
      nickname: tidyOptionalName(nickname),
      ...(isManaged ? toPlanSubjectInput(subject) : {}),
    };

    try {
      await updatePlan({ planId: plan.id, data });
      router.back();
    } catch (error) {
      logger.error("Couldn't save changes to a plan", error, {
        planId: plan.id,
      });
      // A 404 means the plan is gone (removed on another device), so
      // trying again won't help.
      const isPlanGone =
        error instanceof ApiClientError && error.statusCode === 404;
      setSaveError(
        isPlanGone
          ? "This plan isn’t available anymore, so these changes couldn’t be saved."
          : planDetailsErrorMessage(
              error,
              "We couldn’t save your changes just now. Please try again in a moment.",
            ),
      );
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
        <Input
          label="Plan name (optional)"
          value={nickname}
          onChangeText={setNickname}
          onBlur={() => setHasVisitedNickname(true)}
          errorMessage={
            hasVisitedNickname || hasTriedToSave ? nicknameError : undefined
          }
          placeholder={defaultName}
          maxLength={PLAN_FIELD_MAX_LENGTHS.nickname}
          autoCapitalize="sentences"
          autoComplete="off"
          textContentType="none"
          disabled={isSaving}
          containerStyle={styles.nicknameField}
        />
        <Text style={styles.helper}>
          Leave this blank to call it “{defaultName}”.
        </Text>

        {isManaged && (
          <>
            <Text style={styles.sectionLabel}>Who this plan is for</Text>
            <PlanSubjectForm
              values={subject}
              onChange={setSubject}
              showAllErrors={hasTriedToSave}
              disabled={isSaving}
              ownEmail={ownEmail}
            />
          </>
        )}

        {saveError && (
          <Text style={styles.saveError} accessibilityLiveRegion="polite">
            {saveError}
          </Text>
        )}

        <Button
          title="Save"
          onPress={handleSave}
          loading={isSaving}
          style={styles.saveButton}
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
    marginTop: spacing.xl,
  },
  nicknameField: {
    marginBottom: spacing.xs,
  },
  helper: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.normal,
    marginBottom: spacing.xl,
  },
  sectionLabel: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.label,
    color: colors.textTertiary,
    letterSpacing: 1,
    textTransform: "uppercase",
    marginBottom: spacing.md,
  },
  saveError: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.error,
    textAlign: "center",
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.relaxed,
    marginTop: spacing.md,
  },
  saveButton: {
    marginTop: spacing.lg,
  },
});
