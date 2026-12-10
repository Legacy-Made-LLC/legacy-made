/**
 * SharedPlanCard - List card for a plan shared with the current user
 *
 * Shows different UI based on status:
 * - Pending: who invited the user, with accept/decline buttons
 * - Accepted: the plan's chip and name, with a chevron to see it
 */

import type { SharedPlan } from "@/api/types";
import { OpenNowBadge, PlanAvatar } from "@/components/plans/PlanAvatar";
import { PressableCard } from "@/components/ui/Card";
import { borderRadius, colors, spacing, typography } from "@/constants/theme";
import {
  describeSharedPlanOwner,
  getInitial,
  getSharedPlanAccent,
  getSharedPlanName,
  getSharedPlanSubjectName,
} from "@/lib/planDisplay";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { StatusBadge } from "./StatusBadge";

const ACCESS_LEVEL_LABELS: Record<string, string> = {
  full_edit: "Full Edit",
  full_view: "Full View",
  limited_view: "Limited View",
  view_only: "View Only",
};

const ACCESS_TIMING_LABELS: Record<string, string> = {
  immediate: "Immediate",
  upon_passing: "Upon Passing",
};

/** "Full View · Immediate": what the user may do with a shared plan, and when. */
export function describeSharedPlanAccess(sharedPlan: SharedPlan): string {
  return `${ACCESS_LEVEL_LABELS[sharedPlan.accessLevel]} \u00B7 ${ACCESS_TIMING_LABELS[sharedPlan.accessTiming]}`;
}

interface SharedPlanCardProps {
  sharedPlan: SharedPlan;
  /** Called when tapping an accepted plan */
  onPress: () => void;
  /** Called when accepting a pending invitation */
  onAccept?: () => void;
  /** Called when declining a pending invitation */
  onDecline?: () => void;
  /** Whether an accept/decline action is in progress */
  isActioning?: boolean;
  /** True when this plan is the one that is open */
  isOpen?: boolean;
}

export function SharedPlanCard({
  sharedPlan,
  onPress,
  onAccept,
  onDecline,
  isActioning,
  isOpen = false,
}: SharedPlanCardProps) {
  const { ownerFirstName, ownerLastName, accessStatus } = sharedPlan;
  const ownerName = `${ownerFirstName} ${ownerLastName}`.trim();
  const planName = getSharedPlanName(sharedPlan);
  const accessLine = describeSharedPlanAccess(sharedPlan);
  const isPending = accessStatus === "pending";

  // Pending: the invitation is about who sent it. Accepted: about the plan.
  const title = isPending ? `${ownerName} invited you` : planName;
  const detail = isPending ? planName : describeSharedPlanOwner(sharedPlan);

  const cardContent = (
    <View>
      <View style={styles.content}>
        <PlanAvatar
          initial={getInitial(getSharedPlanSubjectName(sharedPlan))}
          accent={getSharedPlanAccent(sharedPlan)}
        />
        <View style={styles.info}>
          <Text style={styles.name} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.detail} numberOfLines={1}>
            {detail}
          </Text>
          <Text style={styles.accessInfo}>{accessLine}</Text>
          {isPending && <StatusBadge status="pending" />}
          {isOpen && !isPending && (
            <View style={styles.badgeRow}>
              <OpenNowBadge />
            </View>
          )}
        </View>
        {!isPending && (
          <Ionicons
            name="chevron-forward"
            size={20}
            color={colors.textTertiary}
            style={styles.chevron}
          />
        )}
      </View>

      {/* Accept / Decline buttons for pending invitations */}
      {isPending && (
        <View style={styles.actions}>
          <Pressable
            onPress={onDecline}
            disabled={isActioning}
            style={({ pressed }) => [
              styles.declineButton,
              pressed && styles.declineButtonPressed,
              isActioning && styles.disabledButton,
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Decline the invitation from ${ownerName}`}
            accessibilityState={{ disabled: Boolean(isActioning) }}
          >
            <Text
              style={[
                styles.declineButtonText,
                isActioning && styles.disabledText,
              ]}
            >
              Decline
            </Text>
          </Pressable>
          <Pressable
            onPress={onAccept}
            disabled={isActioning}
            style={({ pressed }) => [
              styles.acceptButton,
              pressed && styles.acceptButtonPressed,
              isActioning && styles.disabledButton,
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Accept the invitation from ${ownerName}`}
            accessibilityState={{ disabled: Boolean(isActioning) }}
          >
            <Text
              style={[
                styles.acceptButtonText,
                isActioning && styles.disabledText,
              ]}
            >
              Accept
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );

  // Pending cards are not tappable (use action buttons instead)
  if (isPending) {
    return <View style={styles.pendingCard}>{cardContent}</View>;
  }

  const spokenParts = [title, detail, accessLine, isOpen ? "Open now" : null];

  return (
    <PressableCard
      onPress={onPress}
      style={styles.card}
      accessibilityLabel={spokenParts.filter(Boolean).join(", ")}
      accessibilityHint="Shows this plan's details"
    >
      {cardContent}
    </PressableCard>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: spacing.sm,
  },
  pendingCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.md + 4,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.warning,
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
  },
  info: {
    flex: 1,
    marginLeft: spacing.md,
    gap: 2,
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
  },
  badgeRow: {
    marginTop: spacing.xs,
  },
  accessInfo: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.caption,
    color: colors.textTertiary,
  },
  chevron: {
    marginLeft: spacing.sm,
  },
  actions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  declineButton: {
    flex: 1,
    minHeight: 44,
    justifyContent: "center",
    paddingVertical: spacing.sm + 2,
    borderRadius: borderRadius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
  },
  declineButtonPressed: {
    backgroundColor: colors.surfaceSecondary,
  },
  declineButtonText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
  },
  acceptButton: {
    flex: 1,
    minHeight: 44,
    justifyContent: "center",
    paddingVertical: spacing.sm + 2,
    borderRadius: borderRadius.pill,
    backgroundColor: colors.primary,
    alignItems: "center",
  },
  acceptButtonPressed: {
    backgroundColor: colors.primaryPressed,
  },
  acceptButtonText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.bodySmall,
    color: colors.surface,
  },
  disabledButton: {
    opacity: 0.5,
  },
  disabledText: {
    opacity: 0.7,
  },
});
