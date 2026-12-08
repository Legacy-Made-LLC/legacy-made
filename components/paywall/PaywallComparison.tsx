import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { typography } from "@/constants/theme";

import { DEFAULT_PLAN_NAME } from "@/lib/paywall";

import { EmphasisText } from "./shared/EmphasisText";
import { comparisonRows } from "./shared/features";
import { PaywallChrome } from "./shared/PaywallChrome";
import { PaywallFooter } from "./shared/PaywallFooter";
import { PaywallScroll } from "./shared/PaywallScroll";
import { PAYWALL_COLORS } from "./shared/tokens";
import type { PaywallVariantProps } from "./shared/types";

export function PaywallComparison(props: PaywallVariantProps) {
  const insets = useSafeAreaInsets();
  const { copy } = props;
  const rows = comparisonRows(props.limits, copy.features);
  const planName = copy.planName ?? DEFAULT_PLAN_NAME;

  return (
    <View style={[styles.sheet, { paddingTop: insets.top }]}>
      <PaywallScroll contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <Text style={styles.eyebrow}>
            {copy.eyebrow ?? `Free and ${planName}`}
          </Text>
          <EmphasisText
            text={copy.headline ?? "Room for everything *that matters.*"}
            style={styles.headline}
            emphasisStyle={styles.headlineItalic}
            accessibilityRole="header"
          />
          {copy.subhead ? (
            <Text style={styles.subhead}>{copy.subhead}</Text>
          ) : null}
        </View>

        <View style={styles.card}>
          <View style={styles.headerRow}>
            <Text style={styles.headerLabel}>Feature</Text>
            <Text style={styles.headerFree}>Free</Text>
            <View style={styles.headerIndividual}>
              <Text style={styles.headerIndividualLabel}>{planName}</Text>
            </View>
          </View>

          {rows.map((row, index) => (
            <View
              key={row.label}
              style={[styles.row, index > 0 && styles.rowWithTopBorder]}
            >
              <Text style={styles.rowLabel}>{row.label}</Text>
              <Text style={styles.rowFree}>{row.free}</Text>
              <View style={styles.rowIndividual}>
                <Text style={styles.rowIndividualText}>{row.individual}</Text>
              </View>
            </View>
          ))}
        </View>

        <Text style={styles.tagline}>
          Keep your free plan · Upgrade any time
        </Text>
      </PaywallScroll>

      <PaywallFooter
        {...props}
        priceNote={copy.priceNote}
        planName={copy.planName}
        bottomInset={insets.bottom}
        variant="compact"
      />
      <PaywallChrome onDismiss={props.onDismiss} topInset={insets.top} />
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    flex: 1,
    backgroundColor: PAYWALL_COLORS.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: "hidden",
  },
  hero: {
    paddingHorizontal: 28,
    paddingTop: 20,
    paddingBottom: 22,
    gap: 14,
  },
  eyebrow: {
    // Clears the floating close button on the first line.
    paddingRight: 36,
    fontFamily: typography.fontFamily.medium,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 2,
    textTransform: "uppercase",
    color: PAYWALL_COLORS.sagePressed,
  },
  headline: {
    fontFamily: typography.fontFamily.serif,
    fontSize: 30,
    lineHeight: 36,
    color: PAYWALL_COLORS.textPrimary,
    letterSpacing: -0.3,
  },
  headlineItalic: {
    fontFamily: typography.fontFamily.serifItalic,
    color: PAYWALL_COLORS.sageInk,
  },
  card: {
    marginHorizontal: 20,
    backgroundColor: PAYWALL_COLORS.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: PAYWALL_COLORS.line,
    overflow: "hidden",
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: PAYWALL_COLORS.line,
    gap: 8,
  },
  headerLabel: {
    flex: 1,
    fontFamily: typography.fontFamily.medium,
    fontSize: 11,
    letterSpacing: 1,
    textTransform: "uppercase",
    color: PAYWALL_COLORS.textTertiary,
  },
  headerFree: {
    width: 64,
    fontFamily: typography.fontFamily.medium,
    fontSize: 12,
    color: PAYWALL_COLORS.textTertiary,
    textAlign: "center",
  },
  headerIndividual: {
    width: 96,
    backgroundColor: PAYWALL_COLORS.sageTint,
    borderRadius: 8,
    paddingVertical: 4,
    paddingHorizontal: 8,
    alignItems: "center",
  },
  headerIndividualLabel: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: 12,
    color: PAYWALL_COLORS.sageInk,
    letterSpacing: 0.2,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 8,
  },
  rowWithTopBorder: {
    borderTopWidth: 1,
    borderTopColor: PAYWALL_COLORS.line,
  },
  rowLabel: {
    flex: 1,
    fontFamily: typography.fontFamily.regular,
    fontSize: 13.5,
    lineHeight: 18,
    color: PAYWALL_COLORS.textPrimary,
    paddingRight: 8,
  },
  rowFree: {
    width: 64,
    fontFamily: typography.fontFamily.regular,
    fontSize: 13,
    color: PAYWALL_COLORS.textTertiary,
    textAlign: "center",
  },
  rowIndividual: {
    width: 96,
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: 6,
    backgroundColor: PAYWALL_COLORS.sageWash,
    alignItems: "center",
  },
  rowIndividualText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: 13,
    color: PAYWALL_COLORS.sageInk,
  },
  tagline: {
    marginTop: 14,
    textAlign: "center",
    fontFamily: typography.fontFamily.regular,
    fontSize: 12,
    color: PAYWALL_COLORS.textTertiary,
  },
  content: {
    paddingBottom: 8,
  },
  subhead: {
    fontFamily: typography.fontFamily.regular,
    fontSize: 15,
    lineHeight: 22,
    color: PAYWALL_COLORS.textSecondary,
  },
});
