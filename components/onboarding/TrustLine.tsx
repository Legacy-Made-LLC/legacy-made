import { Ionicons } from "@expo/vector-icons";
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { colors, spacing, typography } from "@/constants/theme";

interface TrustLineProps {
  /** One short sentence about privacy or what we won't do */
  text: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * The onboarding trust signal: a small sage lock and one line of text.
 * Shown wherever a screen asks for something personal, always in the same
 * form so people learn to recognize it.
 */
export function TrustLine({ text, style }: TrustLineProps) {
  return (
    <View style={[styles.row, style]}>
      <Ionicons
        name="lock-closed"
        size={LOCK_ICON_SIZE}
        color={colors.primary}
        style={styles.icon}
      />
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

const LOCK_ICON_SIZE = 13;
const TEXT_LINE_HEIGHT =
  typography.sizes.bodySmall * typography.lineHeights.normal;

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "center",
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.sm,
  },
  icon: {
    // Center the lock on the first line of text.
    marginTop: (TEXT_LINE_HEIGHT - LOCK_ICON_SIZE) / 2,
  },
  text: {
    flexShrink: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    lineHeight: TEXT_LINE_HEIGHT,
    color: colors.textSecondary,
  },
});
