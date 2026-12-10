import { revalidateLogic, useForm } from "@tanstack/react-form";
import { useRouter } from "expo-router";
import React, { useCallback } from "react";
import { StyleSheet, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type {
  CreateTrustedContactRequest,
  TrustedContactAccessLevel,
  TrustedContactAccessTiming,
} from "@/api/types";
import { AccessLevelSelector } from "@/components/family/AccessLevelSelector";
import { EmailLookupIndicator } from "@/components/family/EmailLookupIndicator";
import { FormInput } from "@/components/forms/FormInput";
import { FormTextArea } from "@/components/forms/FormTextArea";
import { Button } from "@/components/ui/Button";
import { KeyboardDoneButton } from "@/components/ui/KeyboardDoneButton";
import { colors, spacing, typography } from "@/constants/theme";
import { usePerspectiveText } from "@/contexts/LocaleContext";
import { useNotificationPrompt } from "@/contexts/NotificationPromptContext";
import { useUpgradePrompt } from "@/data/UpgradePromptContext";
import { useCreateTrustedContact } from "@/hooks/queries";
import { usePillarGuard } from "@/hooks/usePillarGuard";
import { usePublicKeyLookup } from "@/hooks/usePublicKeyLookup";
import { toast } from "@/hooks/useToast";
import { useCrypto } from "@/lib/crypto/CryptoProvider";
import { wrapDEKForRecipient } from "@/lib/crypto/wrapDEKForRecipient";
import { isQuotaExceededFor } from "@/lib/entitlementHelpers";
import { logger } from "@/lib/logger";

/** Wording that depends on whose plan is being shared. */
const screenText = {
  owner: {
    lockedDescription:
      "Manage who can access your legacy information and when they can see it.",
    intro:
      "They'll receive an email invitation to view or help manage your plan.",
    notesPlaceholder:
      "Any context about why you're sharing your plan with this person...",
  },
  family: {
    lockedDescription:
      "Manage who can access this plan and when they can see it.",
    intro:
      "They'll receive an email invitation to view or help manage this plan.",
    notesPlaceholder:
      "Any context about why you're sharing this plan with this person...",
  },
  caregiver: {
    lockedDescription:
      "Manage who can access {name's} legacy information and when they can see it.",
    intro:
      "They'll receive an email invitation to view or help manage {name's} plan.",
    notesPlaceholder:
      "Any context about why you're sharing {name's} plan with this person...",
  },
};

export default function NewTrustedContactScreen() {
  const insets = useSafeAreaInsets();
  const text = usePerspectiveText(screenText);
  const router = useRouter();
  const createMutation = useCreateTrustedContact();
  const { showUpgradePrompt } = useUpgradePrompt();
  const { triggerPrompt } = useNotificationPrompt();
  const {
    isLoading: isLookingUp,
    recipientKeys,
    lastLookedUpEmail,
    lookup,
  } = usePublicKeyLookup();
  const { dekCryptoKey } = useCrypto();
  const { guardOverlay } = usePillarGuard({
    pillar: "family_access",
    featureName: "Family Access",
    lockedDescription: text.lockedDescription,
    restrictedDescription:
      "Your access level doesn't include Family Access for this plan.",
  });

  const form = useForm({
    defaultValues: {
      firstName: "",
      lastName: "",
      email: "",
      relationship: "",
      accessLevel: undefined as TrustedContactAccessLevel | undefined,
      accessTiming: "immediate" as TrustedContactAccessTiming,
      notes: "",
    },
    validationLogic: revalidateLogic(),
    onSubmit: async ({ value }) => {
      if (!value.accessLevel) {
        toast.error({ message: "Please select an access level." });
        return;
      }

      try {
        const request: CreateTrustedContactRequest = {
          email: value.email.trim(),
          firstName: value.firstName.trim(),
          lastName: value.lastName.trim(),
          relationship: value.relationship.trim() || undefined,
          accessLevel: value.accessLevel,
          accessTiming: value.accessTiming,
          notes: value.notes.trim() || undefined,
        };

        // Atomic DEK pre-share: if the recipient already has an account, wrap
        // the DEK with each of their device public keys
        if (recipientKeys?.keys.length && dekCryptoKey) {
          try {
            request.deks = await wrapDEKForRecipient(
              dekCryptoKey,
              recipientKeys.userId,
              recipientKeys.keys,
            );
          } catch (dekError) {
            logger.warn("DEK pre-share encryption failed", { error: dekError });
          }
        }

        await createMutation.mutateAsync(request);

        toast.success({
          title: "Invitation sent",
          message: `An invitation has been sent to ${value.email.trim()}.`,
        });

        // Trigger push notification permission prompt (only fires once, on first contact)
        triggerPrompt(value.firstName.trim());

        router.back();
      } catch (err) {
        // Every trusted-contact slot is in use (e.g. one opened elsewhere)
        if (isQuotaExceededFor(err, "trusted_contacts")) {
          showUpgradePrompt({ placement: "trusted_limit_reached" });
          return;
        }
        toast.error({
          title: "Couldn\u2019t send invitation",
          message: "Please check the details and try again.",
        });
      }
    },
  });

  const handleAccessLevelChange = useCallback(
    (value: TrustedContactAccessLevel) => {
      form.setFieldValue("accessLevel", value);
    },
    [form],
  );

  if (guardOverlay) {
    return guardOverlay;
  }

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
        <Text style={styles.intro}>{text.intro}</Text>

        {/* Name fields */}
        <View style={styles.nameRow}>
          <View style={styles.nameField}>
            <form.Field
              name="firstName"
              validators={{
                onBlur: ({ value }) =>
                  !value.trim() ? "First name is required" : undefined,
              }}
            >
              {(field) => (
                <FormInput
                  field={field}
                  label="FIRST NAME"
                  placeholder="First name"
                  autoCapitalize="words"
                  autoComplete="given-name"
                />
              )}
            </form.Field>
          </View>

          <View style={styles.nameField}>
            <form.Field
              name="lastName"
              validators={{
                onBlur: ({ value }) =>
                  !value.trim() ? "Last name is required" : undefined,
              }}
            >
              {(field) => (
                <FormInput
                  field={field}
                  label="LAST NAME"
                  placeholder="Last name"
                  autoCapitalize="words"
                  autoComplete="family-name"
                />
              )}
            </form.Field>
          </View>
        </View>

        <form.Field
          name="email"
          validators={{
            onBlur: ({ value }) => {
              if (!value.trim()) return "Email is required";
              if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()))
                return "Enter a valid email address";
              return undefined;
            },
          }}
          listeners={{
            onBlur: ({ value }) => {
              const trimmed = value.trim();
              if (trimmed && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
                lookup(trimmed);
              }
            },
          }}
        >
          {(field) => (
            <FormInput
              field={field}
              label="EMAIL"
              placeholder="email@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
            />
          )}
        </form.Field>

        <EmailLookupIndicator
          isLoading={isLookingUp}
          found={recipientKeys !== null && recipientKeys.keys.length > 0}
          hasLookedUp={lastLookedUpEmail !== null}
        />

        <form.Field name="relationship">
          {(field) => (
            <FormInput
              field={field}
              label="RELATIONSHIP (OPTIONAL)"
              placeholder="e.g., Sister, Attorney, Financial Advisor"
              autoCapitalize="words"
            />
          )}
        </form.Field>

        {/* Access Level Selector */}
        <View style={styles.selectorSection}>
          <form.Field name="accessLevel">
            {(field) => (
              <AccessLevelSelector
                value={field.state.value}
                onChange={handleAccessLevelChange}
              />
            )}
          </form.Field>
        </View>

        {/* Access Timing Selector */}
        {/* TODO: Hide for MVP. Not implementing anything but immediate access for now. */}
        {/* <View style={styles.selectorSection}>
          <form.Field name="accessTiming">
            {(field) => (
              <AccessTimingSelector
                value={field.state.value}
                onChange={handleAccessTimingChange}
              />
            )}
          </form.Field>
        </View> */}

        {/* Notes */}
        <form.Field name="notes">
          {(field) => (
            <FormTextArea
              field={field}
              label="NOTES (OPTIONAL)"
              placeholder={text.notesPlaceholder}
            />
          )}
        </form.Field>

        {/* Submit Button */}
        <form.Subscribe selector={(state) => [state.isSubmitting]}>
          {([isSubmitting]) => (
            <Button
              title={isSubmitting ? "Sending..." : "Send Invitation"}
              onPress={form.handleSubmit}
              disabled={isSubmitting}
              style={styles.submitButton}
            />
          )}
        </form.Subscribe>
      </KeyboardAwareScrollView>
      <KeyboardDoneButton accentColor={colors.featureFamily} />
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
  nameRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  nameField: {
    flex: 1,
  },
  selectorSection: {
    marginBottom: spacing.lg,
  },
  submitButton: {
    marginTop: spacing.md,
    backgroundColor: colors.featureFamily,
  },
});
