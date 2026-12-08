import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, View } from "react-native";

import { PAYWALL_COLORS } from "./tokens";

interface PaywallChromeProps {
  onDismiss: () => void;
  /** Safe-area top inset in points; the button floats this far down. */
  topInset: number;
}

/**
 * The close button, floating over the top-right of the scrolling content
 * instead of taking its own row, so the headline starts higher. Render it
 * after the scroll view so it stays on top.
 */
export function PaywallChrome({ onDismiss, topInset }: PaywallChromeProps) {
  return (
    <View style={[styles.chrome, { top: topInset + 8 }]}>
      <Pressable
        onPress={onDismiss}
        style={({ pressed }) => [
          styles.closeButton,
          pressed && { opacity: 0.6 },
        ]}
        hitSlop={8}
        accessibilityLabel="Close"
        accessibilityRole="button"
      >
        <Ionicons name="close" size={16} color={PAYWALL_COLORS.textSecondary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  chrome: {
    position: "absolute",
    right: 18,
    zIndex: 10,
    elevation: 10,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: PAYWALL_COLORS.surfaceQuiet,
    alignItems: "center",
    justifyContent: "center",
  },
});
