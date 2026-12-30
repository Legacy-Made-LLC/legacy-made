import { OnboardingHeader } from "@/components/onboarding/OnboardingHeader";
import {
  CONTACT_INTRO_SELF_BUTTON,
  getContactIntroCopy,
  LEAD_CHOICE_COPY,
} from "@/components/onboarding/onboardingCopy";
import { onboardingStyles as styles } from "@/components/onboarding/onboardingStyles";
import { TrustLine } from "@/components/onboarding/TrustLine";
import {
  useOnboardingAudience,
  useOnboardingProgress,
} from "@/components/onboarding/useOnboardingPath";
import { colors, spacing } from "@/constants/theme";
import {
  useOnboardingContext,
  type LeadChoice,
} from "@/data/OnboardingContext";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** The caregiver's two answers, in display order. */
const LEAD_CHOICES: readonly { leadChoice: LeadChoice; label: string }[] = [
  { leadChoice: "me", label: LEAD_CHOICE_COPY.me },
  { leadChoice: "someone_else", label: LEAD_CHOICE_COPY.someoneElse },
];

/**
 * Screen 6, "Who should take the lead?".
 * - Planning for myself: one button, on to naming that person.
 * - Helping someone else: "That's me" (the next screen asks for a backup) or
 *   "Someone else" (the next screen asks for that person).
 */
export default function ContactIntroScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const progress = useOnboardingProgress("contact-intro");
  const audience = useOnboardingAudience();
  const copy = getContactIntroCopy(audience);
  const {
    leadChoice: previousLeadChoice,
    setLeadChoice,
    clearContactAnswers,
    setAsidePlanAnswers,
  } = useOnboardingContext();

  const isCaregiver = audience.planningFor === "other";

  const handleContinue = (leadChoice: LeadChoice | null) => {
    // A different answer changes who the contact form asks for (the lead or
    // a backup), so a contact typed for the earlier answer doesn't fit.
    if (leadChoice !== previousLeadChoice) clearContactAnswers();
    setLeadChoice(leadChoice);
    router.push("/(onboarding)/contact-form");
  };

  // Skipping means no contact, including one typed before going back.
  const handleSkip = () => {
    clearContactAnswers();
    router.push("/(onboarding)/account-creation");
  };

  // Someone with an account signs in to what they already have: no plan is
  // asked for on their behalf, and no contact is added. The answers are only
  // put aside, for someone who meant to sign up.
  const handleSignIn = () => {
    setAsidePlanAnswers();
    router.push("/(auth)/sign-in");
  };

  return (
    <View style={[styles.container, { paddingBottom: insets.bottom }]}>
      <OnboardingHeader showBackButton progress={progress} />

      <ScrollView
        style={styles.content}
        contentContainerStyle={styles.screenScrollContent}
        alwaysBounceVertical={false}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.centerContentGrow}>
          <View style={styles.iconContainer}>
            <Ionicons name="call-outline" size={26} color={colors.primary} />
          </View>
          <Text style={styles.headingSerif}>{copy.heading}</Text>
          <Text style={styles.bodyTextSecondary}>{copy.body}</Text>
          <Text style={[styles.encouragementText, localStyles.encouragement]}>
            {copy.encouragement}
          </Text>
        </View>

        <View style={styles.bottomButtonContainer}>
          <TrustLine text={copy.trustLine} style={localStyles.trustLine} />

          {isCaregiver ? (
            <View style={localStyles.choices}>
              {LEAD_CHOICES.map((choice) => (
                <Pressable
                  key={choice.leadChoice}
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    pressed && styles.secondaryButtonPressed,
                  ]}
                  onPress={() => handleContinue(choice.leadChoice)}
                >
                  <Text style={styles.secondaryButtonText}>{choice.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <Pressable
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.primaryButtonPressed,
              ]}
              onPress={() => handleContinue(null)}
            >
              <Text style={styles.primaryButtonText}>
                {CONTACT_INTRO_SELF_BUTTON}
              </Text>
            </Pressable>
          )}

          <Pressable onPress={handleSkip} hitSlop={12}>
            <Text style={styles.skipText}>{copy.skip}</Text>
          </Pressable>
        </View>

        <View style={styles.signInContainer}>
          <Text style={styles.signInText}>
            Already have an account?{" "}
            <Text style={styles.signInLink} onPress={handleSignIn}>
              Sign In
            </Text>
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const localStyles = StyleSheet.create({
  encouragement: {
    marginTop: spacing.md,
  },
  trustLine: {
    marginBottom: spacing.md,
  },
  choices: {
    gap: spacing.sm + spacing.xs,
  },
});
