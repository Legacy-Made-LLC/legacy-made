/** Shared pieces of the guided screens. */

import { Ionicons } from "@expo/vector-icons";
import React, { useRef } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import {
  borderRadius,
  colors,
  componentStyles,
  spacing,
  typography,
} from "@/constants/theme";
import type { Pillar } from "@/lib/guidance/catalog";

export const PILLAR_LOOK: Record<
  Pillar,
  { tint: string; dark: string; icon: keyof typeof Ionicons.glyphMap }
> = {
  important_info: {
    tint: colors.featureInformationTint,
    dark: colors.featureInformationDark,
    icon: "document-text-outline",
  },
  wishes: {
    tint: colors.featureWishesTint,
    dark: colors.featureWishesDark,
    icon: "heart-outline",
  },
  messages: {
    tint: colors.featureLegacyTint,
    dark: colors.featureLegacyDark,
    icon: "videocam-outline",
  },
  family_access: {
    tint: colors.featureFamilyTint,
    dark: colors.featureFamilyDark,
    icon: "people-outline",
  },
};

/** Fills the screen, and scrolls when text is large. */
export function Page({
  children,
  footer,
}: {
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    <ScrollView
      contentContainerStyle={styles.page}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.grow}>{children}</View>
      <View style={styles.footer}>{footer}</View>
    </ScrollView>
  );
}

const DOUBLE_TAP_MS = 600;

interface GuideButtonProps {
  title: string;
  onPress: () => void;
  /** solid: the one thing to do. outline: an equal choice. quiet: a way out. */
  look?: "solid" | "outline" | "quiet";
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function GuideButton({
  title,
  onPress,
  look = "solid",
  disabled = false,
  style,
}: GuideButtonProps) {
  // A double tap would open the next screen twice
  const lastPress = useRef(0);
  const handlePress = () => {
    const now = Date.now();
    if (now - lastPress.current < DOUBLE_TAP_MS) return;
    lastPress.current = now;
    onPress();
  };
  return (
    <Pressable
      onPress={handlePress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.button,
        look === "solid" && styles.solid,
        look === "outline" && styles.outline,
        look === "quiet" && styles.quiet,
        pressed && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      <Text style={[styles.label, look === "solid" && styles.solidLabel]}>
        {title}
      </Text>
    </Pressable>
  );
}

/** A tap target with a tick box. */
export function TickRow({
  title,
  detail,
  on,
  onPress,
}: {
  title: string;
  detail?: string;
  on: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      style={({ pressed }) => [styles.tickRow, pressed && styles.pressed]}
    >
      <View style={[styles.box, on && styles.boxOn]}>
        {on && <Ionicons name="checkmark" size={16} color={colors.surface} />}
      </View>
      <View style={styles.fill}>
        <Text style={styles.tickTitle}>{title}</Text>
        {detail ? <Text style={styles.tickDetail}>{detail}</Text> : null}
      </View>
    </Pressable>
  );
}

/** One of a few answers, where only one can be picked. */
export function ChoiceRow({
  title,
  on,
  onPress,
}: {
  title: string;
  on: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      style={({ pressed }) => [
        styles.choice,
        on && styles.choiceOn,
        pressed && styles.pressed,
      ]}
    >
      <Text style={styles.choiceText}>{title}</Text>
      <View style={[styles.ring, on && styles.ringOn]} />
    </Pressable>
  );
}

export const textStyles = StyleSheet.create({
  heading: {
    fontFamily: typography.fontFamily.serif,
    fontSize: 26,
    lineHeight: 26 * 1.4,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  lead: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    lineHeight: typography.sizes.body * typography.lineHeights.normal,
    color: colors.textSecondary,
    marginBottom: spacing.lg,
  },
});

const styles = StyleSheet.create({
  page: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  grow: { flexGrow: 1 },
  footer: { paddingTop: spacing.lg },
  fill: { flex: 1 },
  button: {
    minHeight: componentStyles.button.height,
    borderRadius: componentStyles.button.height / 2,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  solid: { backgroundColor: colors.primaryStrong },
  outline: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.primaryStrong,
  },
  quiet: { minHeight: 48 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  disabled: { opacity: 0.5 },
  label: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.body,
    color: colors.primaryStrong,
    textAlign: "center",
  },
  solidLabel: { color: colors.surface },
  choice: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.lg,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  choiceOn: {
    borderColor: colors.primaryStrong,
    backgroundColor: colors.featureInformationTint,
  },
  choiceText: {
    flex: 1,
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.body,
    color: colors.textPrimary,
  },
  ring: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.controlTrackOff,
    backgroundColor: colors.surface,
  },
  ringOn: { borderWidth: 6, borderColor: colors.primaryStrong },
  tickRow: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.lg,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.controlTrackOff,
    alignItems: "center",
    justifyContent: "center",
  },
  boxOn: {
    backgroundColor: colors.primaryStrong,
    borderColor: colors.primaryStrong,
  },
  tickTitle: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.titleSmall,
    color: colors.textPrimary,
  },
  tickDetail: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
  },
});
