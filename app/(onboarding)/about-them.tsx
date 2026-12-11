import { OnboardingHeader } from "@/components/onboarding/OnboardingHeader";
import { ABOUT_THEM_COPY } from "@/components/onboarding/onboardingCopy";
import {
  isAboutThemComplete,
  SUBJECT_FIRST_NAME_MAX_LENGTH,
  SUBJECT_RELATIONSHIP_OPTIONS,
  validateSubjectFirstName,
} from "@/components/onboarding/onboardingPath";
import { onboardingStyles as styles } from "@/components/onboarding/onboardingStyles";
import { useOnboardingProgress } from "@/components/onboarding/useOnboardingPath";
import { colors, spacing, typography } from "@/constants/theme";
import { useOnboardingContext } from "@/data/OnboardingContext";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * Screen 2b, "About them" (caregivers only): the first name and relationship
 * of the person being helped. Kept this light on purpose; their last name,
 * what they're called and their email are asked for later, inside the app.
 */
export default function AboutThemScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const progress = useOnboardingProgress("about-them");
  const {
    subjectFirstName,
    setSubjectFirstName,
    subjectRelationship,
    setSubjectRelationship,
  } = useOnboardingContext();

  const [isNameFocused, setIsNameFocused] = useState(false);

  const firstNameError = validateSubjectFirstName(subjectFirstName);
  const canContinue = isAboutThemComplete({
    subjectFirstName,
    subjectRelationship,
  });

  const handleContinue = () => {
    if (!canContinue) return;
    // Store the name as it will be shown, without stray spaces.
    setSubjectFirstName(subjectFirstName.trim());
    router.push("/(onboarding)/scattered");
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
        <Text style={styles.formTitle}>{ABOUT_THEM_COPY.heading}</Text>
        <Text style={[styles.formSubtitle, localStyles.encouragement]}>
          {ABOUT_THEM_COPY.encouragement}
        </Text>

        {/* First name */}
        <View style={styles.formField}>
          <Text style={[styles.formLabel, localStyles.label]}>
            {ABOUT_THEM_COPY.firstNameLabel}
          </Text>
          <TextInput
            style={[
              styles.formInput,
              isNameFocused && localStyles.inputFocused,
              firstNameError !== undefined && localStyles.inputError,
            ]}
            value={subjectFirstName}
            onChangeText={setSubjectFirstName}
            onFocus={() => setIsNameFocused(true)}
            onBlur={() => setIsNameFocused(false)}
            placeholder={ABOUT_THEM_COPY.firstNamePlaceholder}
            placeholderTextColor={colors.textTertiary}
            autoCapitalize="words"
            autoCorrect={false}
            maxLength={SUBJECT_FIRST_NAME_MAX_LENGTH}
            returnKeyType="done"
            accessibilityLabel={ABOUT_THEM_COPY.firstNamePlaceholder}
          />
          {firstNameError !== undefined ? (
            <Text style={localStyles.errorText}>{firstNameError}</Text>
          ) : (
            <Text style={localStyles.helperText}>
              {ABOUT_THEM_COPY.firstNameHelper}
            </Text>
          )}
        </View>

        {/* Relationship: one tap, no picker */}
        <View style={styles.formField}>
          <Text style={[styles.formLabel, localStyles.label]}>
            {ABOUT_THEM_COPY.relationshipLabel}
          </Text>
          <View style={localStyles.chips} accessibilityRole="radiogroup">
            {SUBJECT_RELATIONSHIP_OPTIONS.map((option) => {
              const isSelected = option.value === subjectRelationship;
              return (
                <Pressable
                  key={option.value}
                  style={({ pressed }) => [
                    localStyles.chip,
                    isSelected && localStyles.chipSelected,
                    pressed && localStyles.chipPressed,
                  ]}
                  onPress={() => setSubjectRelationship(option.value)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={option.label}
                >
                  <Text
                    style={[
                      localStyles.chipText,
                      isSelected && localStyles.chipTextSelected,
                    ]}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.formButtonContainer}>
          <Pressable
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.primaryButtonPressed,
              !canContinue && styles.primaryButtonDisabled,
            ]}
            onPress={handleContinue}
            disabled={!canContinue}
          >
            <Text
              style={[
                styles.primaryButtonText,
                !canContinue && styles.primaryButtonTextDisabled,
              ]}
            >
              {ABOUT_THEM_COPY.button}
            </Text>
          </Pressable>
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const CHIP_MIN_HEIGHT = 44;

const localStyles = StyleSheet.create({
  encouragement: {
    marginBottom: spacing.xl,
  },
  label: {
    textTransform: "uppercase",
  },
  inputFocused: {
    borderColor: colors.primary,
  },
  inputError: {
    borderColor: colors.error,
  },
  helperText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    marginTop: spacing.sm,
  },
  errorText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.error,
    marginTop: spacing.sm,
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  chip: {
    minHeight: CHIP_MIN_HEIGHT,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    borderRadius: CHIP_MIN_HEIGHT / 2,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.featureInformationTint,
  },
  chipPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.98 }],
  },
  chipText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textPrimary,
  },
  chipTextSelected: {
    fontFamily: typography.fontFamily.medium,
  },
});
