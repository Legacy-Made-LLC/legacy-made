import { OnboardingHeader } from "@/components/onboarding/OnboardingHeader";
import {
  getSecurityCopy,
  type SecurityCopy,
} from "@/components/onboarding/onboardingCopy";
import { onboardingStyles as styles } from "@/components/onboarding/onboardingStyles";
import {
  useOnboardingAudience,
  useOnboardingProgress,
} from "@/components/onboarding/useOnboardingPath";
import { EncryptionBadge } from "@/components/ui/EncryptionBadge";
import { colors, spacing, typography } from "@/constants/theme";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** The three points, in display order: an icon and where its wording lives. */
const SECURITY_POINTS: readonly {
  icon: keyof typeof Ionicons.glyphMap;
  copyKey: keyof Pick<
    SecurityCopy,
    "privateByDesign" | "whoCanSee" | "safeToShare"
  >;
}[] = [
  { icon: "lock-closed-outline", copyKey: "privateByDesign" },
  { icon: "eye-off-outline", copyKey: "whoCanSee" },
  { icon: "shield-checkmark-outline", copyKey: "safeToShare" },
];

export default function SecurityScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const progress = useOnboardingProgress("security");
  const copy = getSecurityCopy(useOnboardingAudience());

  const handleContinue = () => {
    router.push("/(onboarding)/contact-intro");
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
          <Text style={styles.headingSerif}>{copy.heading}</Text>

          <View style={localStyles.points}>
            {SECURITY_POINTS.map((point) => (
              <View key={point.copyKey} style={localStyles.pointRow}>
                <View style={localStyles.pointIcon}>
                  <Ionicons
                    name={point.icon}
                    size={22}
                    color={colors.primary}
                  />
                </View>
                <View style={localStyles.pointText}>
                  <Text style={localStyles.pointTitle}>
                    {copy[point.copyKey].title}
                  </Text>
                  <Text style={localStyles.pointDescription}>
                    {copy[point.copyKey].description}
                  </Text>
                </View>
              </View>
            ))}
          </View>

          <EncryptionBadge />

          {copy.ownership !== null && (
            <Text style={localStyles.ownershipText}>{copy.ownership}</Text>
          )}
        </View>

        <View style={styles.bottomButtonContainer}>
          <Pressable
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.primaryButtonPressed,
            ]}
            onPress={handleContinue}
          >
            <Text style={styles.primaryButtonText}>Continue</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const localStyles = StyleSheet.create({
  points: {
    gap: spacing.lg,
    marginBottom: spacing.xl,
  },
  pointRow: {
    flexDirection: "row",
    gap: spacing.md,
    alignItems: "flex-start",
  },
  pointIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary + "12",
    justifyContent: "center",
    alignItems: "center",
    marginTop: 2,
  },
  pointText: {
    flex: 1,
  },
  pointTitle: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.body,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  ownershipText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    textAlign: "center" as const,
    marginTop: spacing.sm,
  },
  pointDescription: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.relaxed,
  },
});
