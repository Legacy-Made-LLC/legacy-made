import { StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { typography } from "@/constants/theme";

import type { QuotaFeature } from "@/api/types";
import { formatLimit } from "@/lib/paywall";

import { EmphasisText } from "./shared/EmphasisText";
import { PaywallChrome } from "./shared/PaywallChrome";
import { PaywallFooter } from "./shared/PaywallFooter";
import { PaywallScroll } from "./shared/PaywallScroll";
import { PAYWALL_COLORS } from "./shared/tokens";
import type { PaywallVariantProps } from "./shared/types";

interface Pillar {
  title: string;
  note: string;
  /** The quota that limits this section on Free. */
  feature: QuotaFeature;
}

const PILLARS: Pillar[] = [
  {
    title: "Important Information",
    note: "accounts, documents, contacts",
    feature: "entries",
  },
  {
    title: "Wishes & Guidance",
    note: "preferences, directives",
    feature: "wishes",
  },
  {
    title: "Legacy Messages",
    note: "letters, recordings, moments",
    feature: "legacy_messages",
  },
  {
    title: "Trusted Contacts",
    note: "who can view your plan",
    feature: "trusted_contacts",
  },
];

/** The stat strip under the sections, from the Individual limits. */
function statsFor(
  limits: PaywallVariantProps["limits"],
): { value: string; label: string }[] {
  const pro = limits.individual;
  const unlimitedAll =
    pro.entries < 0 && pro.wishes < 0 && pro.legacy_messages < 0;
  return [
    {
      value: unlimitedAll ? "\u221e" : formatLimit("entries", pro.entries),
      label: "info, wishes, messages",
    },
    {
      value: formatLimit("storage_mb", pro.storage_mb),
      label: "secure storage",
    },
    {
      value: formatLimit("trusted_contacts", pro.trusted_contacts),
      label: "trusted contacts",
    },
  ];
}

function CheckIcon() {
  return (
    <Svg width={14} height={14} viewBox="0 0 14 14">
      <Path
        d="M3 7.5l3 3 5-6"
        stroke={PAYWALL_COLORS.white}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

export function PaywallPillars(props: PaywallVariantProps) {
  const insets = useSafeAreaInsets();
  const { copy, limits } = props;
  const stats = statsFor(limits);

  return (
    <View style={[styles.sheet, { paddingTop: insets.top }]}>
      <PaywallScroll contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <Text style={styles.eyebrow}>
            {copy.eyebrow ?? "Every section, without limits"}
          </Text>
          <EmphasisText
            text={
              copy.headline ?? "Finish every *section* you\u2019ve started."
            }
            style={styles.headline}
            emphasisStyle={styles.headlineItalic}
            accessibilityRole="header"
          />
          {copy.subhead ? (
            <Text style={styles.subhead}>{copy.subhead}</Text>
          ) : null}
        </View>

        <View style={styles.pillars}>
          {PILLARS.map((pillar) => {
            const free = limits.free[pillar.feature];
            const individual = limits.individual[pillar.feature];
            return (
              <View
                key={pillar.title}
                style={[styles.pillarRow, styles.pillarRowOpen]}
              >
                <View style={[styles.pillarIcon, styles.pillarIconOpen]}>
                  <CheckIcon />
                </View>
                <View style={styles.pillarText}>
                  <Text style={styles.pillarTitle}>
                    {copy.features?.[pillar.feature]?.label ?? pillar.title}
                  </Text>
                  <Text style={styles.pillarNote}>
                    {copy.features?.[pillar.feature]?.note ?? pillar.note}
                  </Text>
                </View>
                <View style={styles.pillarLimits}>
                  <Text style={styles.pillarIndividual}>
                    {formatLimit(pillar.feature, individual)}
                  </Text>
                  <Text style={styles.pillarFree}>
                    Free: {formatLimit(pillar.feature, free)}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>

        <View style={styles.statStrip}>
          {stats.map((stat) => (
            <View key={stat.label} style={styles.statCell}>
              <Text style={styles.statValue}>{stat.value}</Text>
              <Text style={styles.statLabel}>{stat.label}</Text>
            </View>
          ))}
        </View>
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
    paddingBottom: 28,
    backgroundColor: PAYWALL_COLORS.sageTint,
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
  pillars: {
    paddingHorizontal: 20,
    paddingTop: 20,
    gap: 8,
  },
  pillarRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  pillarRowOpen: {
    backgroundColor: PAYWALL_COLORS.sageTint,
    borderColor: "rgba(138,151,133,0.3)",
  },
  pillarIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  pillarIconOpen: {
    backgroundColor: PAYWALL_COLORS.sage,
    borderColor: "rgba(125,138,121,0.4)",
  },
  pillarText: {
    flex: 1,
    minWidth: 0,
  },
  pillarTitle: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: 15,
    lineHeight: 20,
    color: PAYWALL_COLORS.textPrimary,
    letterSpacing: -0.1,
  },
  pillarNote: {
    marginTop: 2,
    fontFamily: typography.fontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: PAYWALL_COLORS.textTertiary,
  },
  pillarLimits: {
    alignItems: "flex-end",
    gap: 1,
  },
  pillarIndividual: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: 13,
    lineHeight: 17,
    color: PAYWALL_COLORS.sageInk,
  },
  pillarFree: {
    fontFamily: typography.fontFamily.regular,
    fontSize: 11,
    lineHeight: 14,
    color: PAYWALL_COLORS.textTertiary,
  },
  subhead: {
    fontFamily: typography.fontFamily.regular,
    fontSize: 15,
    lineHeight: 22,
    color: PAYWALL_COLORS.textSecondary,
  },
  statStrip: {
    marginHorizontal: 20,
    marginTop: 18,
    flexDirection: "row",
    backgroundColor: PAYWALL_COLORS.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: PAYWALL_COLORS.line,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  statCell: {
    flex: 1,
    alignItems: "center",
    gap: 4,
  },
  statValue: {
    fontFamily: typography.fontFamily.serif,
    fontSize: 22,
    lineHeight: 24,
    color: PAYWALL_COLORS.sageInk,
  },
  statLabel: {
    fontFamily: typography.fontFamily.regular,
    fontSize: 10,
    lineHeight: 14,
    color: PAYWALL_COLORS.textTertiary,
    textAlign: "center",
    letterSpacing: 0.2,
  },
  content: {
    paddingBottom: 8,
  },
});
