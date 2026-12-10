/**
 * PlansOverview - Every plan the account can open
 *
 * In order: the user's own plan (or a card to start it), the plans they
 * manage for other people, the plans shared with them, "Add a plan for
 * someone", then the plans they deleted that can still be restored.
 *
 * Tapping a plan shows its detail screen. Opening a plan is a separate,
 * deliberate button there.
 *
 * Shown in two places:
 * - the Plans tab ("tab")
 * - in place of the tabs while no plan is open ("welcome"): an account that
 *   owns no plan yet and isn't looking at a shared one
 */

import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SharedPlanCard } from "@/components/family/SharedPlanCard";
import { DeletedPlans } from "@/components/plans/DeletedPlans";
import { PlanCard } from "@/components/plans/PlanCard";
import { AnimatedListItem } from "@/components/ui/AnimatedListItem";
import { Button } from "@/components/ui/Button";
import { SkeletonCard } from "@/components/ui/SkeletonCard";
import { borderRadius, colors, spacing, typography } from "@/constants/theme";
import { useTranslations } from "@/contexts/LocaleContext";
import { usePlan } from "@/data/PlanProvider";
import {
  useAcceptSharedPlan,
  useCreatePlanMutation,
  useDeclineSharedPlan,
  useDeletedPlansQuery,
} from "@/hooks/queries";
import { useFirstPlanSetupState } from "@/hooks/useFirstPlanSetup";
import {
  clearJustDeletedPlan,
  useJustDeletedPlan,
} from "@/hooks/useJustDeletedPlan";
import { usePlanLimit } from "@/hooks/usePlanLimit";
import { usePlanList } from "@/hooks/usePlanList";
import { usePlanSwitching } from "@/hooks/usePlanSwitching";
import { toast } from "@/hooks/useToast";
import { isQuotaExceededFor } from "@/lib/entitlementHelpers";
import { logger } from "@/lib/logger";
import {
  coversLimitNote,
  isDroppedWhenLimitChanges,
  type AddPlanNoticeKind,
} from "@/lib/paidLimit";
import { canStillBeRestored, describeDeleted } from "@/lib/planDeletion";
import { possessive } from "@/lib/planDisplay";
import {
  DEVICE_REMOVED_MESSAGE,
  isDeviceRemovedError,
} from "@/lib/planSubject";

/** A message under the "Start my plan" card. */
interface StartPlanNotice {
  message: string;
  /** A failure, the plan limit, or the plan limit as the server refused it */
  kind: AddPlanNoticeKind;
}

/** What a screen reader says "Start my plan" does. */
const START_HINT = "Creates a plan for your own information and wishes";
/**
 * Under "Start my plan" while a plan of the user's own is waiting in
 * "Recently deleted": the API refuses to restore it once a new one exists.
 */
const START_AFTER_DELETE_DETAIL =
  "Your earlier plan is under Recently deleted. It can’t be restored while you have a new one.";

/**
 * How long after this list comes into view an announcement waits, so the
 * screen reader has finished moving to the screen (milliseconds).
 */
const ANNOUNCE_AFTER_SCREEN_CHANGE_MS = 600;

/** A message tied to one invitation card. */
interface InvitationNotice {
  planId: string;
  message: string;
}

/** Title and intro for each place the overview is shown. */
const HEADINGS = {
  tab: {
    title: "Plans",
    description: "Your plan, and the plans of the people\nyou’re helping.",
  },
  welcome: {
    title: "Where would you like to start?",
    description:
      "Start a plan of your own, help someone with theirs, or open a plan that’s been shared with you.",
  },
} as const;

interface PlansOverviewProps {
  /** "tab" on the Plans tab; "welcome" while no plan is open */
  variant: keyof typeof HEADINGS;
}

export function PlansOverview({ variant }: PlansOverviewProps) {
  const insets = useSafeAreaInsets();
  const heading = HEADINGS[variant];
  const {
    createFailed: firstPlanFailed,
    failedPlanForName,
    retryCreate: retryFirstPlan,
  } = useFirstPlanSetupState();
  const router = useRouter();
  const translations = useTranslations();
  const familyText = translations.pages.family;
  const { isLoading: isLoadingPlans } = usePlan();
  const { ownPlan, managedPlans, sharedPlans, invitations, isLoadingShared } =
    usePlanList();
  const { canAdd, isAtIncludedLimit, limitNote, showLimit, openUpgrade } =
    usePlanLimit();
  const { switchToOwnedPlan } = usePlanSwitching();

  const createPlanMutation = useCreatePlanMutation();
  const createPlan = createPlanMutation.mutateAsync;
  const isStartingPlan = createPlanMutation.isPending;
  const acceptMutation = useAcceptSharedPlan();
  const acceptInvitation = acceptMutation.mutateAsync;
  const declineMutation = useDeclineSharedPlan();
  const declineInvitation = declineMutation.mutateAsync;

  /** Shown under the "Start my plan" card: a failure, or the plan limit. */
  const [startPlanNotice, setStartPlanNotice] =
    useState<StartPlanNotice | null>(null);
  const [actioningPlanId, setActioningPlanId] = useState<string | null>(null);
  const [invitationNotice, setInvitationNotice] =
    useState<InvitationNotice | null>(null);

  const { data: deletedPlans } = useDeletedPlansQuery();
  // A plan deleted a moment ago sits at the very end of this list: say so
  // at the top, where the person lands.
  // - Only while the plan is still among the deleted ones. One restored on
  //   another device since then is no longer "deleted".
  // - A list that never loaded can't say, so the word stays.
  const notedDeletedPlan = useJustDeletedPlan();
  const justDeletedPlan =
    notedDeletedPlan &&
    (deletedPlans === undefined ||
      deletedPlans.some((plan) => plan.id === notedDeletedPlan.id))
      ? notedDeletedPlan
      : null;
  // A deleted plan of the user's own can't be restored while they have a
  // new one, so "Start my plan" says so before they start it.
  const hasDeletedOwnPlan =
    deletedPlans?.some(
      (plan) =>
        plan.planType === "self" && canStillBeRestored(plan, new Date()),
    ) ?? false;

  // Drop a plan-limit note under "Start my plan" when the limit it describes
  // changes: after the numbers refresh (the subscription loaded, a plan was
  // added or removed elsewhere) the sentence may no longer be true.
  // - A failure message stays until the next try.
  // - A note the server's refusal produced stays until the person's next
  //   action here. Showing it refreshes the numbers, so dropping it when
  //   they change would take the answer away a moment after it appeared.
  const limitState = [canAdd, isAtIncludedLimit, limitNote].join("|");
  const [noticeLimitState, setNoticeLimitState] = useState(limitState);
  if (noticeLimitState !== limitState) {
    setNoticeLimitState(limitState);
    if (startPlanNotice && isDroppedWhenLimitChanges(startPlanNotice.kind)) {
      setStartPlanNotice(null);
    }
  }
  // The limit is never on screen twice: while a note about it sits under
  // "Start my plan", the copy at the bottom steps aside.
  const isStartCardShown = !ownPlan && !isLoadingPlans;
  const isLimitNoteUnderStartCard =
    isStartCardShown && coversLimitNote(startPlanNotice, limitNote);

  /**
   * Ends a refusal note's stay under "Start my plan". Called on the
   * person's next action here (see the comment on limitState above); a
   * failure message or a note from loaded numbers is left alone.
   */
  const dropRefusalNote = useCallback(
    () =>
      setStartPlanNotice((notice) =>
        notice?.kind === "refusal" ? null : notice,
      ),
    [],
  );

  useFocusEffect(
    useCallback(() => {
      // Clear the app's notification badge each time this tab is shown.
      Notifications.setBadgeCountAsync(0);
      // Leaving the tab ends a refusal note's stay.
      return dropRefusalNote;
    }, [dropRefusalNote]),
  );

  // Leaving this list also ends the word about a plan just deleted.
  // - On the "blur" event, not in the cleanup above, which also runs when
  //   the list is taken off screen and put back: deleting the account's
  //   last plan does that (the app shows its loader for a moment), and the
  //   word must still be here afterward.
  const navigation = useNavigation();
  useEffect(
    () => navigation.addListener("blur", () => clearJustDeletedPlan()),
    [navigation],
  );

  // Read the word about a plan just deleted out loud, once this list is on
  // screen. Said any earlier, a screen reader drops it when it moves to the
  // new screen. The note itself is here from the start, which isn't read
  // out as a change.
  useFocusEffect(
    useCallback(() => {
      if (!justDeletedPlan) return undefined;
      const announcing = setTimeout(() => {
        // Queued (iOS): said after whatever the screen reader is saying,
        // not in place of it.
        AccessibilityInfo.announceForAccessibilityWithOptions(
          describeDeleted(justDeletedPlan, new Date()),
          { queue: true },
        );
      }, ANNOUNCE_AFTER_SCREEN_CHANGE_MS);
      return () => clearTimeout(announcing);
    }, [justDeletedPlan]),
  );

  const openPlanDetail = (planId: string) =>
    router.push({ pathname: "/plans/[planId]", params: { planId } });

  const handleStartMyPlan = async () => {
    // A new try: whatever the last one left under the card goes.
    setStartPlanNotice(null);

    // The user's own plan is what sign-up asked for and couldn't get: go
    // through the same step again, so the contact typed during sign-up is
    // added to it.
    if (firstPlanFailed && failedPlanForName === null) {
      retryFirstPlan();
      return;
    }

    // The paywall when upgrading would make room, otherwise a plain note
    // under the card. A refusal from the server brings its own numbers.
    const showPlanLimit = (refusedWith?: unknown) =>
      showLimit(
        (note) =>
          setStartPlanNotice({
            message: note,
            kind: refusedWith === undefined ? "limit" : "refusal",
          }),
        { refusedWith },
      );
    if (!canAdd) {
      showPlanLimit();
      return;
    }

    try {
      const plan = await createPlan({ planType: "self" });
      switchToOwnedPlan(plan);
    } catch (error) {
      // The server has the final say on the limit (e.g. a plan was added
      // on another device).
      if (isQuotaExceededFor(error, "family_profiles")) {
        logger.info("Plan limit reached while starting the user's own plan");
        showPlanLimit(error);
        return;
      }
      logger.error("Couldn't start the user's own plan", error);
      setStartPlanNotice({
        // A removed device can't add a plan; trying again won't help.
        message: isDeviceRemovedError(error)
          ? DEVICE_REMOVED_MESSAGE
          : "We couldn’t start your plan just now. Please try again in a moment.",
        kind: "error",
      });
    }
  };

  const handleAddPerson = () => {
    // The person's next action: a refusal note under "Start my plan" goes.
    dropRefusalNote();
    if (!canAdd) {
      openUpgrade();
      return;
    }
    router.push("/plans/new");
  };

  /**
   * Accept or decline an invitation, showing any problem under its card.
   * @param respond the accept or decline request
   * @param doneTitle toast title on success
   * @param failedMessage message under the card on failure
   */
  const answerInvitation = async (
    planId: string,
    respond: (planId: string) => Promise<unknown>,
    doneTitle: string,
    failedMessage: string,
  ) => {
    // Accept and Decline are the person's next action too: a refusal note
    // under "Start my plan" goes.
    dropRefusalNote();
    setActioningPlanId(planId);
    setInvitationNotice(null);
    try {
      await respond(planId);
      toast.success({ title: doneTitle });
    } catch (error) {
      logger.error("Couldn't answer a shared plan invitation", error, {
        planId,
      });
      setInvitationNotice({ planId, message: failedMessage });
    } finally {
      setActioningPlanId(null);
    }
  };

  const hasSharedSection = invitations.length > 0 || sharedPlans.length > 0;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + spacing.lg + 80 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <Text style={styles.pageTitle} accessibilityRole="header">
          {heading.title}
        </Text>
        <Text style={styles.description}>{heading.description}</Text>
        {justDeletedPlan && (
          <Text style={[styles.notice, styles.headerNotice]}>
            {describeDeleted(justDeletedPlan, new Date())}
          </Text>
        )}
        {/* The plan chosen during sign-up couldn't be created */}
        {variant === "welcome" && firstPlanFailed && (
          <View style={styles.firstPlanFailed}>
            <Text
              style={[styles.notice, styles.noticeError, styles.headerNotice]}
              accessibilityLiveRegion="polite"
            >
              {failedPlanForName
                ? `We couldn’t set up ${possessive(failedPlanForName)} plan just now.`
                : "We couldn’t set up your plan just now."}
            </Text>
            <Button
              title="Try again"
              variant="secondary"
              onPress={retryFirstPlan}
              style={styles.firstPlanRetry}
            />
          </View>
        )}
      </View>

      {/* The user's own plan comes first, with no heading */}
      <View style={styles.section}>
        {ownPlan ? (
          <AnimatedListItem index={0}>
            <PlanCard
              name={ownPlan.name}
              detail={ownPlan.detail}
              initial={ownPlan.initial}
              accent={ownPlan.accent}
              isOpen={ownPlan.isOpen}
              onPress={() => openPlanDetail(ownPlan.id)}
            />
          </AnimatedListItem>
        ) : isLoadingPlans ? (
          <SkeletonCard />
        ) : (
          <AnimatedListItem index={0}>
            <Pressable
              onPress={handleStartMyPlan}
              disabled={isStartingPlan}
              style={({ pressed }) => [
                styles.startCard,
                pressed && styles.dashedPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Start my plan"
              accessibilityHint={
                hasDeletedOwnPlan
                  ? `${START_HINT}. ${START_AFTER_DELETE_DETAIL}`
                  : START_HINT
              }
              accessibilityState={{
                disabled: isStartingPlan,
                busy: isStartingPlan,
              }}
            >
              <View style={styles.startIcon}>
                {isStartingPlan ? (
                  <ActivityIndicator color={colors.primaryStrong} />
                ) : (
                  <Ionicons name="add" size={24} color={colors.primaryStrong} />
                )}
              </View>
              <View style={styles.startText}>
                <Text style={styles.startTitle}>Start my plan</Text>
                <Text style={styles.startDetail}>
                  {hasDeletedOwnPlan
                    ? START_AFTER_DELETE_DETAIL
                    : "A place for your own information and wishes."}
                </Text>
              </View>
            </Pressable>
            {startPlanNotice && (
              <Text
                style={[
                  styles.notice,
                  startPlanNotice.kind === "error" && styles.noticeError,
                ]}
                accessibilityLiveRegion="polite"
              >
                {startPlanNotice.message}
              </Text>
            )}
          </AnimatedListItem>
        )}
      </View>

      {managedPlans.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Plans I manage</Text>
          {managedPlans.map((item, index) => (
            <AnimatedListItem key={item.id} index={index + 1}>
              <PlanCard
                name={item.name}
                detail={item.detail}
                initial={item.initial}
                accent={item.accent}
                isOpen={item.isOpen}
                onPress={() => openPlanDetail(item.id)}
              />
            </AnimatedListItem>
          ))}
        </View>
      )}

      <View style={styles.section}>
        <Text style={styles.sectionLabel}>{familyText.sharedWithMeHeader}</Text>
        {isLoadingShared ? (
          <SkeletonCard />
        ) : hasSharedSection ? (
          <>
            {/* Invitations waiting for an answer come first */}
            {invitations.map((invitation, index) => (
              <AnimatedListItem
                key={invitation.planId}
                index={managedPlans.length + 1 + index}
              >
                <SharedPlanCard
                  sharedPlan={invitation}
                  onPress={() => openPlanDetail(invitation.planId)}
                  onAccept={() =>
                    answerInvitation(
                      invitation.planId,
                      acceptInvitation,
                      "Invitation accepted",
                      "We couldn’t accept this invitation just now. Please try again.",
                    )
                  }
                  onDecline={() =>
                    answerInvitation(
                      invitation.planId,
                      declineInvitation,
                      "Invitation declined",
                      "We couldn’t decline this invitation just now. Please try again.",
                    )
                  }
                  isActioning={actioningPlanId === invitation.planId}
                />
                {invitationNotice?.planId === invitation.planId && (
                  <Text
                    style={[
                      styles.notice,
                      styles.noticeError,
                      styles.invitationNotice,
                    ]}
                    accessibilityLiveRegion="polite"
                  >
                    {invitationNotice.message}
                  </Text>
                )}
              </AnimatedListItem>
            ))}
            {sharedPlans.map((item, index) => (
              <AnimatedListItem
                key={item.id}
                index={managedPlans.length + invitations.length + 1 + index}
              >
                <SharedPlanCard
                  sharedPlan={item.sharedPlan}
                  isOpen={item.isOpen}
                  onPress={() => openPlanDetail(item.id)}
                />
              </AnimatedListItem>
            ))}
          </>
        ) : (
          <Text style={styles.quietNote}>{familyText.sharedWithMeEmpty}</Text>
        )}
      </View>

      {/* Add a person: the button, or a plain note once every plan is used */}
      {isAtIncludedLimit ? (
        !isLimitNoteUnderStartCard && (
          <Text style={[styles.quietNote, styles.limitNote]}>{limitNote}</Text>
        )
      ) : (
        <Pressable
          onPress={handleAddPerson}
          style={({ pressed }) => [
            styles.addButton,
            pressed && styles.dashedPressed,
          ]}
          accessibilityRole="button"
        >
          <Ionicons name="add" size={20} color={colors.primaryStrong} />
          <Text style={styles.addButtonText}>Add a plan for someone</Text>
        </Pressable>
      )}

      {/* Plans deleted in the last 30 days, with a way back */}
      <DeletedPlans />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  header: {
    marginTop: spacing.md,
    marginBottom: spacing.xl,
    alignItems: "center",
  },
  pageTitle: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: 24,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
    textAlign: "center",
  },
  description: {
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
    textAlign: "center",
    lineHeight: typography.sizes.body * typography.lineHeights.normal,
  },
  section: {
    marginBottom: spacing.lg,
  },
  sectionLabel: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.label,
    color: colors.textTertiary,
    letterSpacing: 1,
    textTransform: "uppercase",
    marginBottom: spacing.md,
  },
  // "Start my plan" card
  startCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: spacing.md + 4,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: colors.primary,
    borderRadius: borderRadius.lg,
    marginBottom: spacing.sm,
  },
  dashedPressed: {
    backgroundColor: colors.featureInformationTint,
  },
  startIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.featureInformationTint,
    justifyContent: "center",
    alignItems: "center",
  },
  startText: {
    flex: 1,
    marginLeft: spacing.md,
    gap: 2,
  },
  startTitle: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.titleMedium,
    color: colors.textPrimary,
  },
  startDetail: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
  },
  // Notes and messages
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
  headerNotice: {
    textAlign: "center",
    marginTop: spacing.md,
  },
  firstPlanFailed: {
    alignSelf: "stretch",
    alignItems: "center",
  },
  firstPlanRetry: {
    marginTop: spacing.md,
    alignSelf: "stretch",
  },
  invitationNotice: {
    marginTop: 0,
    marginBottom: spacing.sm,
  },
  quietNote: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.relaxed,
  },
  limitNote: {
    textAlign: "center",
    paddingHorizontal: spacing.md,
  },
  // "Add a plan for someone"
  addButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    minHeight: 52,
    paddingVertical: spacing.md,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: colors.primary,
    borderRadius: borderRadius.lg,
  },
  addButtonText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.body,
    color: colors.primaryStrong,
  },
});
