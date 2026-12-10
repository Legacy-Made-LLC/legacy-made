/**
 * PlanTrustedContacts - Who can see a plan the user owns
 *
 * Shown on plan detail.
 * - The plan that is open: the full list with add, edit and the limit and
 *   upgrade behavior (what the Family tab did before the Plans tab).
 * - An owned plan that isn't open: the same list, read-only, with a line
 *   saying to open the plan to change it. Trusted contacts are always
 *   changed on the open plan, so its keys and limits apply.
 */

import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { Plan } from "@/api/types";
import { UpgradePrompt } from "@/components/entitlements";
import { TrustedContactCard } from "@/components/family/TrustedContactCard";
import { AnimatedListItem } from "@/components/ui/AnimatedListItem";
import { SkeletonCard } from "@/components/ui/SkeletonCard";
import { borderRadius, colors, spacing, typography } from "@/constants/theme";
import { useTranslations } from "@/contexts/LocaleContext";
import { useEntitlements } from "@/data/EntitlementsProvider";
import { useUpgradePrompt } from "@/data/UpgradePromptContext";
import { useTrustedContactsQuery } from "@/hooks/queries";
import { getOwnedPlanName } from "@/lib/planDisplay";

interface PlanTrustedContactsProps {
  /** A plan the user owns */
  plan: Plan;
  /** True when this plan is the one that is open */
  isOpen: boolean;
}

export function PlanTrustedContacts({
  plan,
  isOpen,
}: PlanTrustedContactsProps) {
  return isOpen ? (
    <OpenPlanTrustedContacts />
  ) : (
    <ReadOnlyTrustedContacts plan={plan} />
  );
}

/** The open plan's trusted contacts, with everything needed to manage them. */
function OpenPlanTrustedContacts() {
  const router = useRouter();
  const {
    isLockedPillar,
    isViewOnlyPillar,
    canCreate,
    getQuotaInfo,
    isLoading: isLoadingEntitlements,
    error: entitlementsError,
    refetch: refetchEntitlements,
  } = useEntitlements();
  const { showUpgradePrompt: openUpgradePrompt } = useUpgradePrompt();
  const { data: contacts, isLoading } = useTrustedContactsQuery();
  const translations = useTranslations();
  const t = translations.pages.family;
  const [isLearnMoreOpen, setIsLearnMoreOpen] = useState(false);

  // Free accounts can see who has access but can't invite anyone.
  const needsUpgrade =
    isLockedPillar("family_access") || isViewOnlyPillar("family_access");

  // Trusted-contact slots: pending and accepted contacts use one; declined and
  // revoked ones don't. At the limit, Add opens the upgrade instead of the form.
  const contactQuota = getQuotaInfo("trusted_contacts");
  // Hidden until entitlements load: the Free defaults would show a paid
  // user "0 of 1".
  const contactLimitCaption =
    contactQuota &&
    !contactQuota.unlimited &&
    !isLoadingEntitlements &&
    !entitlementsError
      ? `${contactQuota.current} of ${contactQuota.limit} trusted ${contactQuota.limit === 1 ? "contact" : "contacts"} on this plan`
      : null;

  const handleAddContact = () => {
    if (!canCreate("trusted_contacts")) {
      // The count may be out of date (a contact declined, or was removed on
      // another device). Refresh it, so the next try is judged on current
      // numbers.
      refetchEntitlements();
      openUpgradePrompt({ placement: "trusted_limit_reached" });
      return;
    }
    router.push("/family/contacts/new");
  };

  const hasContacts = Boolean(contacts && contacts.length > 0);

  return (
    <View style={styles.section}>
      <Text style={styles.sectionLabel}>{t.trustedContactsHeader}</Text>

      {isLoading ? (
        <View style={styles.skeletons}>
          <SkeletonCard />
          <SkeletonCard />
        </View>
      ) : needsUpgrade ? (
        <View style={styles.emptyState}>
          <View style={styles.lockedIcon}>
            <Ionicons
              name="lock-closed-outline"
              size={28}
              color={colors.textTertiary}
            />
          </View>
          <Text style={styles.emptyTitle}>Trusted Contacts</Text>
          <Text style={styles.emptyDescription}>
            Upgrade to invite trusted contacts and share access to this plan.
          </Text>
          <Pressable
            onPress={() => setIsLearnMoreOpen(true)}
            style={({ pressed }) => [
              styles.learnMoreButton,
              pressed && styles.learnMoreButtonPressed,
            ]}
            accessibilityRole="button"
          >
            <Text style={styles.learnMoreText}>Learn More</Text>
          </Pressable>
        </View>
      ) : hasContacts ? (
        <View>
          {contacts?.map((contact, index) => (
            <AnimatedListItem key={contact.id} index={index}>
              <TrustedContactCard
                contact={contact}
                onPress={() => router.push(`/family/contacts/${contact.id}`)}
              />
            </AnimatedListItem>
          ))}
          <Pressable
            onPress={handleAddContact}
            style={({ pressed }) => [
              styles.addButton,
              pressed && styles.addButtonPressed,
            ]}
            accessibilityRole="button"
          >
            <Ionicons name="add" size={20} color={colors.featureFamily} />
            <Text style={styles.addButtonText}>Add Trusted Contact</Text>
          </Pressable>
          {contactLimitCaption && (
            <Text style={styles.limitCaption}>{contactLimitCaption}</Text>
          )}
        </View>
      ) : (
        <View style={styles.emptyState}>
          <View style={styles.emptyIcon}>
            <Ionicons
              name="people-outline"
              size={36}
              color={colors.featureFamily}
            />
          </View>
          <Text style={styles.emptyTitle}>{t.emptyTitle}</Text>
          <Text style={styles.emptyDescription}>{t.emptyDescription}</Text>
          <Pressable
            onPress={handleAddContact}
            style={({ pressed }) => [
              styles.emptyButton,
              pressed && styles.emptyButtonPressed,
            ]}
            accessibilityRole="button"
          >
            <Text style={styles.emptyButtonText}>{t.emptyButton}</Text>
          </Pressable>
        </View>
      )}

      {needsUpgrade && (
        <UpgradePrompt
          visible={isLearnMoreOpen}
          onClose={() => setIsLearnMoreOpen(false)}
          title="Unlock Trusted Contacts"
          message="Upgrade to invite trusted contacts and share access to this plan."
          placement="pillar_locked_trusted"
        />
      )}
    </View>
  );
}

/** The trusted contacts of an owned plan that isn't open: look, don't touch. */
function ReadOnlyTrustedContacts({ plan }: { plan: Plan }) {
  const {
    data: contacts,
    isLoading,
    isError,
  } = useTrustedContactsQuery(plan.id);

  // "Open Linda's plan to …"; the user's own plan reads better as "your plan".
  const planReference =
    plan.planType === "self" && !plan.nickname?.trim()
      ? "your plan"
      : getOwnedPlanName(plan);
  const hasContacts = Boolean(contacts && contacts.length > 0);

  return (
    <View style={styles.section}>
      <Text style={styles.sectionLabel}>Trusted contacts</Text>

      {isLoading ? (
        <View style={styles.skeletons}>
          <SkeletonCard />
        </View>
      ) : isError ? (
        <Text style={styles.quietNote}>
          We couldn’t load who can see this plan just now.
        </Text>
      ) : hasContacts ? (
        contacts?.map((contact, index) => (
          <AnimatedListItem key={contact.id} index={index}>
            <TrustedContactCard contact={contact} />
          </AnimatedListItem>
        ))
      ) : (
        <Text style={styles.quietNote}>No one else can see this plan yet.</Text>
      )}

      {!isLoading && !isError && (
        <Text style={styles.quietNote}>
          Open {planReference} to change who can see it.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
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
  skeletons: {
    gap: spacing.sm,
  },
  quietNote: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.relaxed,
    marginTop: spacing.xs,
  },
  limitCaption: {
    fontSize: typography.sizes.caption,
    color: colors.textTertiary,
    textAlign: "center",
    marginTop: spacing.xs,
  },
  addButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    minHeight: 52,
    paddingVertical: spacing.md,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: colors.featureFamily,
    borderRadius: borderRadius.lg,
    marginTop: spacing.sm,
  },
  addButtonPressed: {
    backgroundColor: colors.featureFamilyTint,
  },
  addButtonText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.body,
    color: colors.featureFamily,
  },
  emptyState: {
    alignItems: "center",
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: colors.border,
    borderRadius: borderRadius.lg,
  },
  learnMoreButton: {
    minHeight: 44,
    justifyContent: "center",
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.pill,
    borderWidth: 1,
    borderColor: colors.featureFamily,
  },
  learnMoreButtonPressed: {
    backgroundColor: colors.featureFamilyTint,
  },
  learnMoreText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.body,
    color: colors.featureFamilyDark,
  },
  lockedIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.surfaceSecondary,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: spacing.md,
  },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.featureFamilyTint,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: spacing.lg,
  },
  emptyTitle: {
    fontFamily: typography.fontFamily.serifBold,
    fontSize: typography.sizes.titleLarge,
    color: colors.textPrimary,
    textAlign: "center",
    marginBottom: spacing.sm,
  },
  emptyDescription: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
    textAlign: "center",
    lineHeight: typography.sizes.body * typography.lineHeights.relaxed,
    marginBottom: spacing.xl,
  },
  emptyButton: {
    backgroundColor: colors.featureFamily,
    minHeight: 52,
    justifyContent: "center",
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
    borderRadius: borderRadius.pill,
    minWidth: 200,
    alignItems: "center",
  },
  emptyButtonPressed: {
    opacity: 0.9,
  },
  emptyButtonText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.body,
    color: colors.surface,
  },
});
