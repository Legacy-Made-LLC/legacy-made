import { OnboardingHeader } from "@/components/onboarding/OnboardingHeader";
import { getSuccessCopy } from "@/components/onboarding/onboardingCopy";
import { onboardingStyles as styles } from "@/components/onboarding/onboardingStyles";
import { TrustLine } from "@/components/onboarding/TrustLine";
import {
  useOnboardingAudience,
  useOnboardingProgress,
} from "@/components/onboarding/useOnboardingPath";
import { spacing } from "@/constants/theme";
import { useOnboardingContext } from "@/data/OnboardingContext";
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

/**
 * Screen 8, the payoff after naming the first contact: what was just done,
 * in the user's own terms, and a reminder that nothing is shared yet.
 */
export default function SuccessScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const progress = useOnboardingProgress("success");
  const audience = useOnboardingAudience();
  const { contactFirstName } = useOnboardingContext();
  const copy = getSuccessCopy(audience, contactFirstName);

  const checkmarkScale = useRef(new Animated.Value(0)).current;
  const contentOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.spring(checkmarkScale, {
        toValue: 1,
        tension: 100,
        friction: 8,
        useNativeDriver: true,
      }),
      Animated.timing(contentOpacity, {
        toValue: 1,
        duration: 400,
        useNativeDriver: true,
        easing: Easing.out(Easing.ease),
      }),
    ]).start();
  }, [checkmarkScale, contentOpacity]);

  const handleContinue = () => {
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
          <Animated.View
            style={[
              styles.successCheckmark,
              { transform: [{ scale: checkmarkScale }] },
            ]}
          >
            <Text style={styles.successCheckmarkText}>&#x2713;</Text>
          </Animated.View>

          <Animated.View style={{ opacity: contentOpacity }}>
            <Text style={styles.headingSerif}>{copy.heading}</Text>
            <Text style={styles.bodyTextSecondary}>{copy.encouragement}</Text>
            <TrustLine text={copy.trustLine} style={localStyles.trustLine} />
          </Animated.View>
        </View>

        <Animated.View
          style={[styles.bottomButtonContainer, { opacity: contentOpacity }]}
        >
          <Pressable
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.primaryButtonPressed,
            ]}
            onPress={handleContinue}
          >
            <Text style={styles.primaryButtonText}>{copy.button}</Text>
          </Pressable>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

const localStyles = StyleSheet.create({
  trustLine: {
    marginTop: spacing.lg,
  },
});
