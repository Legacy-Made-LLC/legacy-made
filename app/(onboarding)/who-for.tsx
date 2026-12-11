import { OnboardingHeader } from "@/components/onboarding/OnboardingHeader";
import { WHO_FOR_COPY } from "@/components/onboarding/onboardingCopy";
import { onboardingStyles as styles } from "@/components/onboarding/onboardingStyles";
import { useOnboardingProgress } from "@/components/onboarding/useOnboardingPath";
import { colors, spacing, typography } from "@/constants/theme";
import {
  useOnboardingContext,
  type PlanningFor,
} from "@/data/OnboardingContext";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useRef } from "react";
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** The two answers, in display order. */
const CHOICES: readonly {
  planningFor: Extract<PlanningFor, "self" | "other">;
  title: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  {
    planningFor: "self",
    ...WHO_FOR_COPY.selfCard,
    icon: "person-outline",
  },
  {
    planningFor: "other",
    ...WHO_FOR_COPY.otherCard,
    icon: "people-outline",
  },
];

// Entrance animation: the cards fade in one after another, then the footer.
const ANIMATION = {
  INITIAL_DELAY: 150,
  STAGGER_DELAY: 120,
  FADE_DURATION: 450,
  INITIAL_OFFSET: 12,
};

/**
 * Screen 2, "What brought you here?". The answer picks the path through the
 * rest of onboarding:
 * - planning for myself: straight on
 * - helping someone else: "About them" first, then the same screens worded
 *   for that person
 * - "Have an invitation?": straight to account creation, with no plan
 */
export default function WhoForScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const progress = useOnboardingProgress("who-for");
  const {
    planningFor: previousPlanningFor,
    setPlanningFor,
    setLeadChoice,
    clearContactAnswers,
  } = useOnboardingContext();

  // One value per card, plus one for the footer below them
  const footerIndex = CHOICES.length;
  const itemAnimations = useRef(
    [...Array(CHOICES.length + 1)].map(() => new Animated.Value(0)),
  ).current;

  useEffect(() => {
    Animated.stagger(
      ANIMATION.STAGGER_DELAY,
      itemAnimations.map((animation) =>
        Animated.timing(animation, {
          toValue: 1,
          duration: ANIMATION.FADE_DURATION,
          delay: ANIMATION.INITIAL_DELAY,
          useNativeDriver: true,
          easing: Easing.out(Easing.ease),
        }),
      ),
    ).start();
  }, [itemAnimations]);

  /** Fade and slide-up style for the item at `index`. */
  const entranceStyle = (index: number) => ({
    opacity: itemAnimations[index],
    transform: [
      {
        translateY: itemAnimations[index].interpolate({
          inputRange: [0, 1],
          outputRange: [ANIMATION.INITIAL_OFFSET, 0],
        }),
      },
    ],
  });

  const handleChoose = (planningFor: "self" | "other") => {
    // Coming back and choosing the other path: the contact step asks a
    // different question there, so its earlier answers don't carry over.
    if (previousPlanningFor !== null && previousPlanningFor !== planningFor) {
      setLeadChoice(null);
      clearContactAnswers();
    }
    setPlanningFor(planningFor);
    router.push(
      planningFor === "other"
        ? "/(onboarding)/about-them"
        : "/(onboarding)/scattered",
    );
  };

  // Someone who was invited as a trusted contact needs an account, not a
  // plan. A pending invitation is matched to the account by email address,
  // so it is waiting for them once they are signed in.
  const handleHaveInvitation = () => {
    setPlanningFor("invited");
    router.push("/(onboarding)/account-creation");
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
          <Text style={[styles.headingSerif, localStyles.heading]}>
            {WHO_FOR_COPY.heading}
          </Text>
          <Text style={[styles.encouragementText, localStyles.encouragement]}>
            {WHO_FOR_COPY.encouragement}
          </Text>

          {CHOICES.map((choice, index) => (
            <Animated.View
              key={choice.planningFor}
              style={entranceStyle(index)}
            >
              <Pressable
                style={({ pressed }) => [
                  localStyles.card,
                  pressed && localStyles.cardPressed,
                ]}
                onPress={() => handleChoose(choice.planningFor)}
                accessibilityRole="button"
                accessibilityLabel={`${choice.title}. ${choice.description}`}
              >
                <View style={localStyles.cardIcon}>
                  <Ionicons
                    name={choice.icon}
                    size={24}
                    color={colors.primary}
                  />
                </View>
                <View style={localStyles.cardText}>
                  <Text style={localStyles.cardTitle}>{choice.title}</Text>
                  <Text style={localStyles.cardDescription}>
                    {choice.description}
                  </Text>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={20}
                  color={colors.textTertiary}
                />
              </Pressable>
            </Animated.View>
          ))}

          <Animated.Text
            style={[localStyles.addMoreLater, entranceStyle(footerIndex)]}
          >
            {WHO_FOR_COPY.addMoreLater}
          </Animated.Text>
        </View>

        <Animated.View
          style={[styles.signInContainer, entranceStyle(footerIndex)]}
        >
          <Pressable
            onPress={handleHaveInvitation}
            hitSlop={12}
            accessibilityRole="link"
          >
            <Text style={localStyles.invitationLink}>
              {WHO_FOR_COPY.invitationLink}
            </Text>
          </Pressable>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

const localStyles = StyleSheet.create({
  heading: {
    marginBottom: spacing.sm,
  },
  encouragement: {
    marginBottom: spacing.xl,
  },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
    marginBottom: spacing.md,
  },
  cardPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.98 }],
  },
  cardIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.featureInformationTint,
    justifyContent: "center",
    alignItems: "center",
  },
  cardText: {
    flex: 1,
  },
  cardTitle: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.titleMedium,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  cardDescription: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.normal,
  },
  addMoreLater: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    textAlign: "center",
    marginTop: spacing.sm,
  },
  invitationLink: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.body,
    color: colors.primary,
  },
});
