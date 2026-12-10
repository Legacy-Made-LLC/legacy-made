import { Select } from "@/components/ui/Select";
import { RELATIONSHIP_OPTIONS } from "@/components/forms/ContactFormFields";
import { OnboardingHeader } from "@/components/onboarding/OnboardingHeader";
import { getContactFormCopy } from "@/components/onboarding/onboardingCopy";
import { getContactRole } from "@/components/onboarding/onboardingPath";
import { onboardingStyles as styles } from "@/components/onboarding/onboardingStyles";
import { TrustLine } from "@/components/onboarding/TrustLine";
import {
  useOnboardingAudience,
  useOnboardingProgress,
} from "@/components/onboarding/useOnboardingPath";
import { colors, spacing, typography } from "@/constants/theme";
import { useOnboardingContext } from "@/data/OnboardingContext";
import { FormInput } from "@/components/forms/FormInput";
import { getErrorMessage } from "@/components/forms/form-utils";
import { onboardingContactSchema } from "@/components/forms";
import { Ionicons } from "@expo/vector-icons";
import { revalidateLogic, useForm, useStore } from "@tanstack/react-form";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * Screen 7, the first contact: a name and relationship.
 * - Usually the person who takes the lead.
 * - For a caregiver who said "That's me": the backup who steps in if the
 *   caregiver can't.
 */
export default function ContactFormScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const progress = useOnboardingProgress("contact-form");
  const audience = useOnboardingAudience();
  const {
    planningFor,
    leadChoice,
    contactFirstName,
    setContactFirstName,
    contactLastName,
    setContactLastName,
    contactRelationship,
    setContactRelationship,
    clearContactAnswers,
  } = useOnboardingContext();
  const copy = getContactFormCopy(
    audience,
    getContactRole(planningFor, leadChoice),
  );

  const form = useForm({
    defaultValues: {
      firstName: contactFirstName,
      lastName: contactLastName,
      relationship: contactRelationship,
    },
    validationLogic: revalidateLogic(),
    validators: {
      onDynamic: onboardingContactSchema,
    },
    onSubmit: async ({ value }) => {
      setContactFirstName(value.firstName);
      setContactLastName(value.lastName);
      setContactRelationship(value.relationship);
      router.push("/(onboarding)/success");
    },
  });

  // Sync form changes to context so values persist during navigation
  const formValues = useStore(form.store, (state) => state.values);

  React.useEffect(() => {
    if (formValues.firstName !== contactFirstName)
      setContactFirstName(formValues.firstName);
    if (formValues.lastName !== contactLastName)
      setContactLastName(formValues.lastName);
    if (formValues.relationship !== contactRelationship)
      setContactRelationship(formValues.relationship);
  }, [
    formValues,
    contactFirstName,
    contactLastName,
    contactRelationship,
    setContactFirstName,
    setContactLastName,
    setContactRelationship,
  ]);

  // Skipping means no contact, even when something was typed. The form is
  // emptied too: this screen stays mounted under the next one, and it copies
  // its fields back into the onboarding answers.
  const handleSkip = () => {
    form.reset({ firstName: "", lastName: "", relationship: "" });
    clearContactAnswers();
    router.push("/(onboarding)/account-creation");
  };

  return (
    <View style={[styles.container, { paddingBottom: insets.bottom }]}>
      <OnboardingHeader showBackButton progress={progress} />

      <KeyboardAwareScrollView
        style={styles.formScrollView}
        contentContainerStyle={styles.formContent}
        bottomOffset={20}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.iconContainer}>
          <Ionicons name="call-outline" size={26} color={colors.primary} />
        </View>
        <Text style={styles.formTitle}>{copy.title}</Text>
        <Text style={styles.formSubtitle}>{copy.subtitle}</Text>
        <Text style={localStyles.laterHint}>{copy.laterHint}</Text>

        {/* First Name & Last Name */}
        <View style={localStyles.nameRow}>
          <View style={localStyles.nameField}>
            <form.Field name="firstName">
              {(field: Parameters<typeof FormInput>[0]["field"]) => (
                <FormInput
                  field={field}
                  label="First name"
                  placeholder="First name"
                  autoCapitalize="words"
                  autoCorrect={false}
                  containerStyle={localStyles.nameFieldInput}
                />
              )}
            </form.Field>
          </View>

          <View style={localStyles.nameField}>
            <form.Field name="lastName">
              {(field: Parameters<typeof FormInput>[0]["field"]) => (
                <FormInput
                  field={field}
                  label="Last name"
                  placeholder="Last name"
                  autoCapitalize="words"
                  autoCorrect={false}
                  containerStyle={localStyles.nameFieldInput}
                />
              )}
            </form.Field>
          </View>
        </View>

        {/* Relationship */}
        <form.Field name="relationship">
          {(field: Parameters<typeof FormInput>[0]["field"]) => {
            const hasError =
              field.state.meta.isTouched && field.state.meta.errors.length > 0;
            const errorMsg = hasError
              ? getErrorMessage(field.state.meta.errors[0])
              : null;
            return (
              <Select
                label={copy.relationshipLabel}
                value={field.state.value}
                onValueChange={field.handleChange}
                onBlur={field.handleBlur}
                options={RELATIONSHIP_OPTIONS.map((opt) => ({
                  value: opt,
                  label: opt,
                }))}
                placeholder="Select..."
                errorMessage={errorMsg}
              />
            );
          }}
        </form.Field>

        {copy.helper !== null && (
          <Text style={localStyles.helperText}>{copy.helper}</Text>
        )}
        <TrustLine text={copy.trustLine} style={localStyles.trustLine} />

        <View style={styles.formButtonContainer}>
          <form.Subscribe
            selector={(state) => [state.canSubmit, state.isSubmitting]}
          >
            {([canSubmit, isSubmitting]) => (
              <Pressable
                style={({ pressed }) => [
                  styles.primaryButton,
                  pressed && styles.primaryButtonPressed,
                  (!canSubmit || isSubmitting) && styles.primaryButtonDisabled,
                ]}
                onPress={() => form.handleSubmit()}
                disabled={!canSubmit || isSubmitting}
              >
                <Text
                  style={[
                    styles.primaryButtonText,
                    !canSubmit && styles.primaryButtonTextDisabled,
                  ]}
                >
                  {copy.button}
                </Text>
              </Pressable>
            )}
          </form.Subscribe>
          <Pressable onPress={handleSkip} hitSlop={12}>
            <Text style={styles.skipText}>{copy.skip}</Text>
          </Pressable>
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const localStyles = StyleSheet.create({
  nameRow: {
    flexDirection: "row",
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  nameField: {
    flex: 1,
  },
  nameFieldInput: {
    marginBottom: 0,
  },
  laterHint: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textTertiary,
    textAlign: "center",
    marginBottom: spacing.xl,
  },
  helperText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    textAlign: "center",
    marginTop: spacing.sm,
  },
  trustLine: {
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
});
