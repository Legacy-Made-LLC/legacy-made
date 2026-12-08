import { Pressable, StyleSheet, Text, View } from "react-native";

import { typography } from "@/constants/theme";
import {
  type BillingPeriod,
  DEFAULT_PLAN_NAME,
  type PlanOption,
} from "@/lib/paywall";

import { FOOTER_MAX_FONT_SCALE, PAYWALL_COLORS } from "./tokens";

interface PlanPickerProps {
  plans: PlanOption[];
  selectedPeriod: BillingPeriod;
  savingsPercent: number | null;
  /** The paid plan's name; defaults to DEFAULT_PLAN_NAME. */
  planName?: string;
  disabled: boolean;
  onSelect: (period: BillingPeriod) => void;
}

/**
 * Annual and monthly side by side, annual first and preselected.
 *
 * - With one plan there's nothing to choose, so it shows that plan as a line.
 * - Prices come from the store, so currency and amount are always current.
 */
export function PlanPicker({
  plans,
  selectedPeriod,
  savingsPercent,
  planName = DEFAULT_PLAN_NAME,
  disabled,
  onSelect,
}: PlanPickerProps) {
  if (plans.length === 0) return null;

  if (plans.length === 1) {
    const [plan] = plans;
    return (
      <Text
        maxFontSizeMultiplier={FOOTER_MAX_FONT_SCALE}
        style={styles.singlePlan}
      >
        Legacy Made {planName} · {plan.priceString} /{" "}
        {plan.period === "year" ? "year" : "month"}
      </Text>
    );
  }

  return (
    <View>
      <Text
        maxFontSizeMultiplier={FOOTER_MAX_FONT_SCALE}
        style={styles.planName}
      >
        Legacy Made {planName}
      </Text>
      <View style={styles.row} accessibilityRole="radiogroup">
        {plans.map((plan) => {
          const selected = plan.period === selectedPeriod;
          const isAnnual = plan.period === "year";
          const detail = isAnnual
            ? plan.perMonthString
              ? `${plan.perMonthString} / month`
              : "Billed once a year"
            : "Billed monthly";
          return (
            <Pressable
              key={plan.period}
              onPress={() => onSelect(plan.period)}
              disabled={disabled}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, selected, disabled }}
              accessibilityLabel={`${isAnnual ? "Annual" : "Monthly"}, ${plan.priceString} per ${plan.period}${
                isAnnual && savingsPercent
                  ? `, save ${savingsPercent} percent`
                  : ""
              }`}
              style={({ pressed }) => [
                styles.tile,
                selected ? styles.tileSelected : styles.tileIdle,
                pressed && !selected && styles.tilePressed,
              ]}
            >
              {isAnnual && savingsPercent ? (
                <View style={styles.badge}>
                  <Text
                    maxFontSizeMultiplier={FOOTER_MAX_FONT_SCALE}
                    style={styles.badgeText}
                  >
                    Save {savingsPercent}%
                  </Text>
                </View>
              ) : null}
              <View style={styles.tileHeader}>
                <Text
                  maxFontSizeMultiplier={FOOTER_MAX_FONT_SCALE}
                  style={[styles.period, selected && styles.periodSelected]}
                >
                  {isAnnual ? "Annual" : "Monthly"}
                </Text>
                <View style={[styles.radio, selected && styles.radioSelected]}>
                  {selected ? <View style={styles.radioDot} /> : null}
                </View>
              </View>
              <Text
                maxFontSizeMultiplier={FOOTER_MAX_FONT_SCALE}
                style={styles.price}
              >
                {plan.priceString}
                <Text
                  maxFontSizeMultiplier={FOOTER_MAX_FONT_SCALE}
                  style={styles.per}
                >
                  {" "}
                  / {plan.period}
                </Text>
              </Text>
              <Text
                maxFontSizeMultiplier={FOOTER_MAX_FONT_SCALE}
                style={styles.detail}
              >
                {detail}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  singlePlan: {
    fontFamily: typography.fontFamily.medium,
    fontSize: 13,
    lineHeight: 18,
    color: PAYWALL_COLORS.textPrimary,
    textAlign: "center",
    paddingBottom: 2,
  },
  planName: {
    fontFamily: typography.fontFamily.medium,
    fontSize: 13,
    lineHeight: 18,
    color: PAYWALL_COLORS.textSecondary,
    textAlign: "center",
  },
  row: {
    flexDirection: "row",
    gap: 10,
    paddingTop: 14,
  },
  tile: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1.5,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 2,
  },
  tileSelected: {
    borderColor: PAYWALL_COLORS.sage,
    backgroundColor: PAYWALL_COLORS.sageWash,
  },
  tileIdle: {
    borderColor: PAYWALL_COLORS.line,
    backgroundColor: PAYWALL_COLORS.surface,
  },
  tilePressed: {
    backgroundColor: PAYWALL_COLORS.surfaceQuiet,
  },
  badge: {
    position: "absolute",
    top: -10,
    left: 12,
    backgroundColor: PAYWALL_COLORS.sageInk,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: 11,
    lineHeight: 15,
    color: PAYWALL_COLORS.white,
    letterSpacing: 0.2,
  },
  tileHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 2,
  },
  period: {
    fontFamily: typography.fontFamily.medium,
    fontSize: 13,
    lineHeight: 18,
    color: PAYWALL_COLORS.textSecondary,
  },
  periodSelected: {
    color: PAYWALL_COLORS.sageInk,
  },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: PAYWALL_COLORS.hairline,
    alignItems: "center",
    justifyContent: "center",
  },
  radioSelected: {
    borderColor: PAYWALL_COLORS.sage,
  },
  radioDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: PAYWALL_COLORS.sage,
  },
  price: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: 18,
    lineHeight: 24,
    color: PAYWALL_COLORS.textPrimary,
    letterSpacing: -0.2,
  },
  per: {
    fontFamily: typography.fontFamily.regular,
    fontSize: 13,
    color: PAYWALL_COLORS.textSecondary,
  },
  detail: {
    fontFamily: typography.fontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: PAYWALL_COLORS.textTertiary,
  },
});
