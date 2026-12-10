import { colors } from "@/constants/theme";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Image, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { OnboardingProgress } from "./onboardingPath";
import { onboardingStyles as styles } from "./onboardingStyles";

interface OnboardingHeaderProps {
  showBackButton?: boolean;
  /**
   * Progress dots for this screen (see useOnboardingProgress). Leave out for
   * a screen without dots, such as the intro.
   */
  progress?: OnboardingProgress;
}

export function OnboardingHeader({
  showBackButton = false,
  progress,
}: OnboardingHeaderProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const handleBack = () => {
    router.back();
  };

  return (
    <View style={{ paddingTop: insets.top }}>
      <View style={styles.headerContainer}>
        <View style={styles.headerLeft}>
          {showBackButton && (
            <Pressable
              onPress={handleBack}
              style={({ pressed }) => [
                styles.backButton,
                pressed && styles.backButtonPressed,
              ]}
              hitSlop={12}
            >
              <Ionicons
                name="arrow-back"
                size={24}
                color={colors.textPrimary}
              />
            </Pressable>
          )}
        </View>
        <Image
          source={require("@/assets/images/muted-green-circle-logo.png")}
          style={styles.logo}
          resizeMode="contain"
        />
        <View style={styles.headerRight} />
      </View>
      {progress !== undefined && (
        <View
          style={styles.progressContainer}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`Step ${progress.currentStep} of ${progress.totalSteps}`}
          accessibilityValue={{
            min: 0,
            max: progress.totalSteps,
            now: progress.currentStep,
          }}
        >
          {Array.from({ length: progress.totalSteps }, (_, index) => (
            <View
              key={index}
              style={[
                styles.progressDot,
                index < progress.currentStep && styles.progressDotCompleted,
              ]}
            />
          ))}
        </View>
      )}
    </View>
  );
}
