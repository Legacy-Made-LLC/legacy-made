import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { typography } from "@/constants/theme";

import type { BillingPeriod, PlanOption } from "@/lib/paywall";

import { PlanPicker } from "./PlanPicker";
import { FOOTER_MAX_FONT_SCALE, PAYWALL_COLORS } from "./tokens";

interface PaywallFooterProps {
  plans: PlanOption[];
  selectedPeriod: BillingPeriod;
  savingsPercent: number | null;
  /** Optional line above the plans, from offering metadata. */
  priceNote?: string;
  /** The paid plan's name, from offering metadata. */
  planName?: string;
  ctaCopy: string;
  disclosure: string;
  loading: boolean;
  purchasing: boolean;
  restoring: boolean;
  error: string | null;
  bottomInset: number;
  variant?: "standard" | "compact";
  onSelectPlan: (period: BillingPeriod) => void;
  onPurchase: () => void;
  onRestore: () => void;
  onOpenTerms: () => void;
  onOpenPrivacy: () => void;
}

export function PaywallFooter({
  plans,
  selectedPeriod,
  savingsPercent,
  priceNote,
  planName,
  ctaCopy,
  disclosure,
  loading,
  purchasing,
  restoring,
  error,
  bottomInset,
  variant = "standard",
  onSelectPlan,
  onPurchase,
  onRestore,
  onOpenTerms,
  onOpenPrivacy,
}: PaywallFooterProps) {
  // A purchase and a restore must never run at once: both sync entitlements
  // and navigate away when they finish.
  const busy = purchasing || restoring;
  const disabled = loading || busy;

  return (
    <View
      style={[
        styles.footer,
        variant === "compact" && styles.footerCompact,
        { paddingBottom: bottomInset + 28 },
      ]}
    >
      {priceNote ? (
        <Text
          maxFontSizeMultiplier={FOOTER_MAX_FONT_SCALE}
          style={styles.priceNote}
        >
          {priceNote}
        </Text>
      ) : null}

      <PlanPicker
        plans={plans}
        selectedPeriod={selectedPeriod}
        savingsPercent={savingsPercent}
        planName={planName}
        disabled={disabled}
        onSelect={onSelectPlan}
      />

      {error ? (
        <Text
          maxFontSizeMultiplier={FOOTER_MAX_FONT_SCALE}
          style={styles.errorText}
        >
          {error}
        </Text>
      ) : null}

      <Pressable
        onPress={onPurchase}
        disabled={disabled}
        style={({ pressed }) => [
          styles.cta,
          disabled && styles.ctaDisabled,
          pressed && !disabled && styles.ctaPressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel={ctaCopy}
      >
        {purchasing ? (
          <ActivityIndicator color={PAYWALL_COLORS.white} />
        ) : (
          <Text
            maxFontSizeMultiplier={FOOTER_MAX_FONT_SCALE}
            style={styles.ctaLabel}
          >
            {loading ? "Loading…" : ctaCopy}
          </Text>
        )}
      </Pressable>

      <Text
        maxFontSizeMultiplier={FOOTER_MAX_FONT_SCALE}
        style={styles.disclosure}
      >
        {disclosure}
      </Text>

      <View style={styles.footerLinks}>
        <Pressable onPress={onOpenTerms} hitSlop={6}>
          <Text
            maxFontSizeMultiplier={FOOTER_MAX_FONT_SCALE}
            style={styles.footerLink}
          >
            Terms
          </Text>
        </Pressable>
        <View style={styles.footerDot} />
        <Pressable onPress={onOpenPrivacy} hitSlop={6}>
          <Text
            maxFontSizeMultiplier={FOOTER_MAX_FONT_SCALE}
            style={styles.footerLink}
          >
            Privacy
          </Text>
        </Pressable>
        <View style={styles.footerDot} />
        <Pressable
          onPress={onRestore}
          disabled={busy}
          hitSlop={6}
          accessibilityRole="button"
        >
          <Text
            maxFontSizeMultiplier={FOOTER_MAX_FONT_SCALE}
            style={[styles.footerLink, busy && styles.footerLinkDisabled]}
          >
            {restoring ? "Restoring…" : "Restore Purchases"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: {
    paddingHorizontal: 24,
    paddingTop: 20,
    gap: 14,
  },
  footerCompact: {
    paddingTop: 12,
  },
  priceNote: {
    fontFamily: typography.fontFamily.medium,
    fontSize: 13,
    lineHeight: 18,
    color: PAYWALL_COLORS.sageInk,
    textAlign: "center",
  },
  cta: {
    minHeight: 54,
    paddingVertical: 12,
    borderRadius: 27,
    backgroundColor: PAYWALL_COLORS.sage,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  ctaPressed: {
    backgroundColor: PAYWALL_COLORS.sagePressed,
  },
  ctaDisabled: {
    opacity: 0.6,
  },
  ctaLabel: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: 16,
    lineHeight: 20,
    color: PAYWALL_COLORS.white,
    letterSpacing: -0.08,
  },
  disclosure: {
    fontFamily: typography.fontFamily.regular,
    fontSize: 11,
    lineHeight: 16,
    color: PAYWALL_COLORS.textTertiary,
    textAlign: "center",
    paddingHorizontal: 8,
    paddingTop: 2,
  },
  footerLinks: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
    paddingTop: 6,
  },
  footerLink: {
    fontFamily: typography.fontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: PAYWALL_COLORS.textSecondary,
  },
  footerLinkDisabled: {
    opacity: 0.5,
  },
  footerDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: PAYWALL_COLORS.hairline,
  },
  errorText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: 13,
    lineHeight: 18,
    color: PAYWALL_COLORS.error,
    textAlign: "center",
    paddingHorizontal: 8,
  },
});
