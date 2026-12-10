/**
 * Plan detail - One plan, and what the user can do with it
 *
 * For a plan the user owns (their own or one they manage):
 * - its name, and for a managed plan who it is for
 * - "Open this plan" when it isn't the open one
 * - a way to edit its name and details
 * - who can see it (see PlanTrustedContacts)
 * - its Legacy Made recovery switch (see PlanRecoverySwitch)
 * - "Delete this plan", which asks first and can be undone for 30 days
 *
 * For a plan shared with the user: its name, who shared it, the access they
 * were given, and "Open this plan". Recovery belongs to the plan's owner, so
 * it isn't shown here.
 *
 * Nothing here opens a plan by accident: switching only happens through the
 * "Open this plan" button.
 */

import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { describeSharedPlanAccess } from "@/components/family/SharedPlanCard";
import { OpenNowBadge, PlanAvatar } from "@/components/plans/PlanAvatar";
import { PlanRecoverySwitch } from "@/components/plans/PlanRecoverySwitch";
import { PlanTrustedContacts } from "@/components/plans/PlanTrustedContacts";
import { AnimatedListItem } from "@/components/ui/AnimatedListItem";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SkeletonCard } from "@/components/ui/SkeletonCard";
import { colors, spacing, typography } from "@/constants/theme";
import { usePlan } from "@/data/PlanProvider";
import { useDeletePlanMutation } from "@/hooks/queries";
import {
  usePlanList,
  type OwnedPlanListItem,
  type PlanListItem,
  type SharedPlanListItem,
} from "@/hooks/usePlanList";
import { usePlanSwitching, useShowTab } from "@/hooks/usePlanSwitching";
import { logger } from "@/lib/logger";
import {
  describeDeleteConfirmation,
  describeDeleted,
  describeDeleteError,
} from "@/lib/planDeletion";
import { getRelationshipLabel } from "@/lib/planSubject";

/** Chip size at the top of the screen. */
const HERO_AVATAR_SIZE = 72;

export default function PlanDetailScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { planId } = useLocalSearchParams<{ planId: string }>();
  const { isLoading: isLoadingPlans } = usePlan();
  const { ownPlan, managedPlans, sharedPlans, isLoadingShared } = usePlanList();

  const everyPlan: PlanListItem[] = [
    ...(ownPlan ? [ownPlan] : []),
    ...managedPlans,
    ...sharedPlans,
  ];
  const item = everyPlan.find((candidate) => candidate.id === planId) ?? null;

  const showTab = useShowTab();
  const deleteMutation = useDeletePlanMutation();
  const deletePlan = deleteMutation.mutateAsync;
  // True from the moment the person confirms until this screen closes. The
  // plan leaves the list before the screen does, and must not be reported
  // as "isn't available anymore" in between.
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  /** Deletes the plan once the person has confirmed, then shows Plans. */
  const handleDelete = async (plan: OwnedPlanListItem["plan"]) => {
    setIsDeleting(true);
    setDeleteError(null);
    try {
      const deletedPlan = await deletePlan(plan.id);
      // The Plans list says it was deleted, and shows it under "Recently
      // deleted" with Restore. Read out too: the list's note is on screen
      // from the start, which a screen reader doesn't announce.
      AccessibilityInfo.announceForAccessibility(
        describeDeleted(deletedPlan, new Date()),
      );
      showTab("/(app)/(tabs)/plans");
    } catch (error) {
      logger.error("Couldn't delete a plan", error, { planId: plan.id });
      setDeleteError(describeDeleteError(error));
      setIsDeleting(false);
    }
  };

  /** Asks before deleting: what goes, who is told, and how long it keeps. */
  const confirmDelete = (plan: OwnedPlanListItem["plan"]) => {
    const confirmation = describeDeleteConfirmation(plan);
    Alert.alert(
      confirmation.title,
      confirmation.message,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: confirmation.confirmLabel,
          style: "destructive",
          onPress: () => {
            handleDelete(plan);
          },
        },
      ],
      // Android: a tap outside the question closes it, like Cancel.
      { cancelable: true },
    );
  };

  if (!item) {
    const isStillLoading = isLoadingPlans || isLoadingShared;
    return (
      <View style={[styles.container, styles.content]}>
        {isDeleting ? (
          <ActivityIndicator
            style={styles.deleting}
            color={colors.primary}
            accessibilityLabel="Deleting this plan"
          />
        ) : isStillLoading ? (
          <SkeletonCard />
        ) : (
          <View style={styles.missing}>
            <Text style={styles.missingTitle}>
              This plan isn’t available anymore
            </Text>
            <Text style={styles.missingBody}>
              It may have been removed, or your access to it may have changed.
            </Text>
            <Button
              title="Back to Plans"
              variant="secondary"
              onPress={() => router.back()}
            />
          </View>
        )}
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + spacing.xl },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.hero}>
        <PlanAvatar
          initial={item.initial}
          accent={item.accent}
          size={HERO_AVATAR_SIZE}
        />
        <Text style={styles.planName} accessibilityRole="header">
          {item.name}
        </Text>
        {item.detail && <Text style={styles.planDetail}>{item.detail}</Text>}
        {item.isOpen && (
          <View style={styles.heroBadge}>
            <OpenNowBadge />
          </View>
        )}
      </View>

      {item.kind === "shared" ? (
        <SharedPlanDetail item={item} />
      ) : (
        <OwnedPlanDetail
          item={item}
          onDelete={() => confirmDelete(item.plan)}
          isDeleting={isDeleting}
          deleteError={deleteError}
        />
      )}
    </ScrollView>
  );
}

interface OwnedPlanDetailProps {
  item: OwnedPlanListItem;
  /** Asks the person to confirm, then deletes the plan */
  onDelete: () => void;
  /** True while the delete is running */
  isDeleting: boolean;
  /** Why the last delete failed, shown under the button; null for none */
  deleteError: string | null;
}

/** Detail for the user's own plan or a plan they manage. */
function OwnedPlanDetail({
  item,
  onDelete,
  isDeleting,
  deleteError,
}: OwnedPlanDetailProps) {
  const router = useRouter();
  const { switchToOwnedPlan } = usePlanSwitching();
  const { plan } = item;
  const isManaged = item.kind === "managed";

  const fullName = [plan.forName, plan.forLastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");

  const openEdit = () =>
    router.push({
      pathname: "/plans/[planId]/edit",
      params: { planId: plan.id },
    });

  return (
    <>
      {!item.isOpen && (
        <AnimatedListItem index={0}>
          <Button
            title="Open this plan"
            onPress={() => switchToOwnedPlan(plan)}
            style={styles.openButton}
          />
        </AnimatedListItem>
      )}

      <AnimatedListItem index={1}>
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>
            {isManaged ? "Who this plan is for" : "About this plan"}
          </Text>
          <Card>
            {isManaged ? (
              <>
                <InfoRow label="Name" value={fullName} />
                <InfoRow label="You call them" value={plan.forCalledName} />
                <InfoRow
                  label="Relationship"
                  value={getRelationshipLabel(plan.forRelationship)}
                />
                <InfoRow label="Email" value={plan.forEmail} />
              </>
            ) : (
              <InfoRow label="Plan name" value={item.name} />
            )}
            <Pressable
              onPress={openEdit}
              style={({ pressed }) => [
                styles.editLink,
                pressed && styles.editLinkPressed,
              ]}
              accessibilityRole="button"
            >
              <Ionicons
                name="create-outline"
                size={18}
                color={colors.primaryStrong}
              />
              <Text style={styles.editLinkText}>
                {isManaged ? "Edit details" : "Rename this plan"}
              </Text>
            </Pressable>
          </Card>
        </View>
      </AnimatedListItem>

      <AnimatedListItem index={2}>
        <PlanTrustedContacts plan={plan} isOpen={item.isOpen} />
      </AnimatedListItem>

      <AnimatedListItem index={3}>
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Recovery</Text>
          <Card>
            <PlanRecoverySwitch
              plan={plan}
              title="Legacy Made recovery"
              description="Legacy Made can store a protected recovery backup for this plan, used only if you request help restoring access."
            />
          </Card>
        </View>
      </AnimatedListItem>

      <AnimatedListItem index={4}>
        <View style={styles.section}>
          <Button
            title="Delete this plan"
            variant="destructive"
            onPress={onDelete}
            loading={isDeleting}
          />
          {deleteError && (
            <Text style={styles.deleteError} accessibilityLiveRegion="polite">
              {deleteError}
            </Text>
          )}
        </View>
      </AnimatedListItem>
    </>
  );
}

/** Detail for a plan someone shared with the user. */
function SharedPlanDetail({ item }: { item: SharedPlanListItem }) {
  const { switchToSharedPlan } = usePlanSwitching();
  const { sharedPlan } = item;
  const ownerName =
    `${sharedPlan.ownerFirstName} ${sharedPlan.ownerLastName}`.trim();

  return (
    <>
      {!item.isOpen && (
        <AnimatedListItem index={0}>
          <Button
            title="Open this plan"
            onPress={() => switchToSharedPlan(sharedPlan)}
            style={styles.openButton}
          />
        </AnimatedListItem>
      )}

      <AnimatedListItem index={1}>
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Shared with you</Text>
          <Card>
            <InfoRow label="Shared by" value={ownerName} />
            <InfoRow
              label="Your access"
              value={describeSharedPlanAccess(sharedPlan)}
            />
          </Card>
        </View>
      </AnimatedListItem>
    </>
  );
}

interface InfoRowProps {
  label: string;
  /** Nothing is rendered when there is no value */
  value: string | null | undefined;
}

/** One labeled fact about a plan; read as a single line by screen readers. */
function InfoRow({ label, value }: InfoRowProps) {
  const text = value?.trim();
  if (!text) return null;

  return (
    <View
      style={styles.infoRow}
      accessible
      accessibilityLabel={`${label}: ${text}`}
    >
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{text}</Text>
    </View>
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
  hero: {
    alignItems: "center",
    marginBottom: spacing.xl,
  },
  planName: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.sizes.displayMedium,
    color: colors.textPrimary,
    textAlign: "center",
    marginTop: spacing.md,
  },
  planDetail: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
    textAlign: "center",
    marginTop: spacing.xs,
  },
  heroBadge: {
    marginTop: spacing.sm,
  },
  openButton: {
    marginBottom: spacing.xl,
  },
  section: {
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
  infoRow: {
    marginBottom: spacing.md,
  },
  infoLabel: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.caption,
    color: colors.textTertiary,
    marginBottom: 2,
  },
  infoValue: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textPrimary,
  },
  editLink: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: spacing.sm,
    minHeight: 44,
  },
  editLinkPressed: {
    opacity: 0.6,
  },
  editLinkText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.body,
    color: colors.primaryStrong,
  },
  // Delete
  deleting: {
    paddingTop: spacing.xl,
  },
  deleteError: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.error,
    textAlign: "center",
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.relaxed,
    marginTop: spacing.xs,
  },
  // Plan not found
  missing: {
    alignItems: "stretch",
    paddingTop: spacing.xl,
  },
  missingTitle: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.sizes.titleLarge,
    color: colors.textPrimary,
    textAlign: "center",
    marginBottom: spacing.sm,
  },
  missingBody: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
    textAlign: "center",
    lineHeight: typography.sizes.body * typography.lineHeights.relaxed,
    marginBottom: spacing.xl,
  },
});
