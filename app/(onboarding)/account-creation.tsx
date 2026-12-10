import { AppleSignInButton } from "@/components/auth/AppleSignInButton";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { FormInput, signUpSchema } from "@/components/forms";
import { OnboardingHeader } from "@/components/onboarding/OnboardingHeader";
import { getAccountCreationCopy } from "@/components/onboarding/onboardingCopy";
import {
  buildPendingContact,
  buildPlanIntent,
} from "@/components/onboarding/onboardingPath";
import { onboardingStyles as styles } from "@/components/onboarding/onboardingStyles";
import { TrustLine } from "@/components/onboarding/TrustLine";
import {
  useOnboardingAudience,
  useOnboardingProgress,
} from "@/components/onboarding/useOnboardingPath";
import { EXTERNAL_LINKS } from "@/constants/links";
import { colors, spacing } from "@/constants/theme";
import { useOnboardingContext } from "@/data/OnboardingContext";
import { logger } from "@/lib/logger";
import { useSignUp } from "@clerk/expo";
import { revalidateLogic, useForm } from "@tanstack/react-form";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export default function AccountCreationScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { signUp } = useSignUp();
  const {
    firstName,
    setFirstName,
    lastName,
    setLastName,
    userEmail,
    setUserEmail,
    planningFor,
    subjectFirstName,
    subjectRelationship,
    leadChoice,
    contactFirstName,
    contactLastName,
    contactRelationship,
    contactPhone,
    contactEmail,
    setPendingPlanIntent,
    clearPendingPlanIntent,
    setPendingContact,
    clearPendingContact,
  } = useOnboardingContext();
  const progress = useOnboardingProgress("account-creation");
  const copy = getAccountCreationCopy(useOnboardingAudience());

  // Hand the onboarding answers to the code that runs after sign-in: who the
  // first plan is for, and the contact to put on it.
  // - Set while this screen is showing, so they are in place whichever way
  //   the account gets created (email code, Apple or Google), and again when
  //   the user comes back here from the sign-in screen.
  // - A skipped contact step hands over "no contact", so one typed on an
  //   earlier trip through onboarding doesn't carry over.
  // - Left alone when no path is chosen: that is the state right after
  //   sign-up, when the answers have been cleared and handed over already.
  useFocusEffect(
    useCallback(() => {
      if (planningFor === null) return;
      setPendingPlanIntent(
        buildPlanIntent({
          planningFor,
          subjectFirstName,
          subjectRelationship,
        }),
      );
      setPendingContact(
        buildPendingContact({
          planningFor,
          leadChoice,
          contactFirstName,
          contactLastName,
          contactRelationship,
          contactPhone,
          contactEmail,
        }),
      );
    }, [
      planningFor,
      subjectFirstName,
      subjectRelationship,
      leadChoice,
      contactFirstName,
      contactLastName,
      contactRelationship,
      contactPhone,
      contactEmail,
      setPendingPlanIntent,
      setPendingContact,
    ]),
  );

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const form = useForm({
    defaultValues: {
      firstName,
      lastName,
      email: userEmail,
    },
    validationLogic: revalidateLogic(),
    validators: {
      onDynamic: signUpSchema,
    },
    onSubmit: async ({ value }) => {
      if (!signUp) return;

      setIsLoading(true);
      setError("");

      try {
        // Update context with form values
        setFirstName(value.firstName.trim());
        setLastName(value.lastName.trim());
        setUserEmail(value.email.trim());

        const { error: createError } = await signUp.create({
          firstName: value.firstName.trim(),
          lastName: value.lastName.trim(),
          emailAddress: value.email.trim(),
        });

        if (createError) {
          setError(
            createError.message || "An error occurred. Please try again.",
          );
          return;
        }

        const { error: sendError } = await signUp.verifications.sendEmailCode();

        if (sendError) {
          setError(sendError.message || "Could not send verification code.");
          return;
        }

        router.push("/(onboarding)/verify-otp");
      } catch (err) {
        setError("An error occurred. Please try again.");
        logger.error("Account creation failed", err);
      } finally {
        setIsLoading(false);
      }
    },
  });

  // Someone with an account signs in to what they already have: no plan is
  // asked for on their behalf, and no contact is added.
  const handleSignIn = () => {
    clearPendingPlanIntent();
    clearPendingContact();
    router.push("/(auth)/sign-in");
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
        <Text style={[styles.encouragementText, localStyles.encouragement]}>
          {copy.encouragement}
        </Text>
        <Text style={styles.formTitle}>{copy.title}</Text>
        <Text style={styles.formSubtitle}>{copy.subtitle}</Text>

        {error ? (
          <View style={styles.errorContainer}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <View style={styles.nameRow}>
          <View style={styles.nameField}>
            <form.Field
              name="firstName"
              listeners={{
                onChange: ({ value }) => setFirstName(value),
              }}
            >
              {(field) => (
                <FormInput
                  field={field}
                  label="First Name"
                  placeholder="First"
                  autoCapitalize="words"
                  autoCorrect={false}
                  textContentType="givenName"
                />
              )}
            </form.Field>
          </View>
          <View style={styles.nameField}>
            <form.Field
              name="lastName"
              listeners={{
                onChange: ({ value }) => setLastName(value),
              }}
            >
              {(field) => (
                <FormInput
                  field={field}
                  label="Last Name"
                  placeholder="Last"
                  autoCapitalize="words"
                  autoCorrect={false}
                  textContentType="familyName"
                />
              )}
            </form.Field>
          </View>
        </View>

        <form.Field
          name="email"
          listeners={{
            onChange: ({ value }) => setUserEmail(value),
          }}
        >
          {(field) => (
            <FormInput
              field={field}
              label="Email"
              placeholder="your@email.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="emailAddress"
            />
          )}
        </form.Field>

        <TrustLine text={copy.trustLine} style={localStyles.trustLine} />

        <View style={styles.formButtonContainer}>
          <Text style={styles.verificationExplanation}>
            We&apos;ll send a code to your email to verify it&apos;s you.
          </Text>
          <form.Subscribe
            selector={(state) => [state.canSubmit, state.isSubmitting]}
          >
            {([canSubmit, isSubmitting]) => (
              <Pressable
                style={({ pressed }) => [
                  styles.primaryButton,
                  pressed && styles.primaryButtonPressed,
                  (!canSubmit || isLoading || isSubmitting) &&
                    styles.primaryButtonDisabled,
                ]}
                onPress={() => form.handleSubmit()}
                disabled={!canSubmit || isLoading || isSubmitting}
              >
                {isLoading || isSubmitting ? (
                  <ActivityIndicator color={colors.surface} />
                ) : (
                  <Text
                    style={[
                      styles.primaryButtonText,
                      !canSubmit && styles.primaryButtonTextDisabled,
                    ]}
                  >
                    Send verification code
                  </Text>
                )}
              </Pressable>
            )}
          </form.Subscribe>

          <View style={styles.dividerContainer}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or</Text>
            <View style={styles.dividerLine} />
          </View>

          <AppleSignInButton />
          <GoogleSignInButton />

          <Text style={styles.termsText}>
            By continuing, you agree to our{" "}
            <Text
              style={styles.termsLink}
              onPress={() => Linking.openURL(EXTERNAL_LINKS.termsOfService)}
            >
              Terms of Service
            </Text>{" "}
            and{" "}
            <Text
              style={styles.termsLink}
              onPress={() => Linking.openURL(EXTERNAL_LINKS.privacyPolicy)}
            >
              Privacy Policy
            </Text>
            .
          </Text>
        </View>

        <View style={styles.signInContainer}>
          <Text style={styles.signInText}>
            Already have an account?{" "}
            <Text style={styles.signInLink} onPress={handleSignIn}>
              Sign In
            </Text>
          </Text>
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const localStyles = StyleSheet.create({
  encouragement: {
    marginBottom: spacing.sm,
  },
  trustLine: {
    marginBottom: spacing.md,
  },
});
