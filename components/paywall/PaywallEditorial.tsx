import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { typography } from "@/constants/theme";

import { DEFAULT_PLAN_NAME } from "@/lib/paywall";

import { EmphasisText } from "./shared/EmphasisText";
import { freeIncludes, limitPhrase, plansPhrase } from "./shared/features";
import { PaywallChrome } from "./shared/PaywallChrome";
import { PaywallFooter } from "./shared/PaywallFooter";
import { PaywallScroll } from "./shared/PaywallScroll";
import { PAYWALL_COLORS } from "./shared/tokens";
import type { PaywallVariantProps } from "./shared/types";

interface Feature {
  title: string;
  note: string;
}

const DEFAULT_HEADLINE = "A quiet gift for\n*the people you love.*";
const DEFAULT_SUBHEAD =
  "You\u2019ve been organizing what matters. Upgrading removes the limits, so your people find everything exactly where you left it.";

/**
 * The reasons to upgrade, worded from the API's limits.
 * - Titles carry the live limits; notes can be reworded per offering.
 * - Plans come last, and only when Individual includes more than Free.
 */
function featuresFor(
  limits: PaywallVariantProps["limits"],
  overrides: PaywallVariantProps["copy"]["features"],
): Feature[] {
  const pro = limits.individual;
  const noteFor = (feature: keyof typeof pro, fallback: string) =>
    overrides?.[feature]?.note ?? fallback;
  const withFree = (note: string, free: string | null) =>
    free ? `${note} ${free}` : note;
  const features: Feature[] = [
    {
      title: limitPhrase("entries", pro.entries, "important information items"),
      note: withFree(
        noteFor("entries", "Accounts, documents, contacts."),
        freeIncludes("entries", limits),
      ),
    },
    {
      title: limitPhrase("wishes", pro.wishes, "wishes & guidance pages"),
      note: withFree(
        noteFor("wishes", "Preferences, directives, and decisions."),
        freeIncludes("wishes", limits),
      ),
    },
    {
      title: limitPhrase(
        "legacy_messages",
        pro.legacy_messages,
        "legacy messages",
      ),
      note: withFree(
        noteFor(
          "legacy_messages",
          "Letters, audio, and video for the people who matter.",
        ),
        freeIncludes("legacy_messages", limits),
      ),
    },
    {
      title: limitPhrase("storage_mb", pro.storage_mb, "secure storage"),
      note: `${noteFor("storage_mb", "For deeds, scans, and family photos.")} ${limitPhrase(
        "trusted_contacts",
        pro.trusted_contacts,
        "trusted contacts",
      )}.`,
    },
  ];

  if (limits.free.family_profiles !== pro.family_profiles) {
    features.push({
      title: plansPhrase(pro.family_profiles),
      note: `${noteFor(
        "family_profiles",
        "One for you, and one for each person you\u2019re helping.",
      )} Free includes ${plansPhrase(limits.free.family_profiles).toLowerCase()}.`,
    });
  }
  return features;
}

export function PaywallEditorial(props: PaywallVariantProps) {
  const insets = useSafeAreaInsets();
  const { copy } = props;
  const features = featuresFor(props.limits, copy.features);

  return (
    <View style={[styles.sheet, { paddingTop: insets.top }]}>
      <PaywallScroll contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <Text style={styles.eyebrow}>
            {copy.eyebrow ??
              `Legacy Made \u00b7 ${copy.planName ?? DEFAULT_PLAN_NAME}`}
          </Text>
          <EmphasisText
            text={copy.headline ?? DEFAULT_HEADLINE}
            style={styles.headline}
            emphasisStyle={styles.headlineItalic}
            accessibilityRole="header"
          />
          <Text style={styles.subhead}>{copy.subhead ?? DEFAULT_SUBHEAD}</Text>
        </View>

        <View style={styles.features}>
          {features.map((feature) => (
            <View key={feature.title} style={styles.featureRow}>
              <View style={styles.featureDot} />
              <View style={styles.featureText}>
                <Text style={styles.featureTitle}>{feature.title}</Text>
                <Text style={styles.featureNote}>{feature.note}</Text>
              </View>
            </View>
          ))}
        </View>
      </PaywallScroll>

      <PaywallFooter
        {...props}
        priceNote={copy.priceNote}
        planName={copy.planName}
        bottomInset={insets.bottom}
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
    paddingHorizontal: 32,
    paddingTop: 20,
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
    marginBottom: 18,
  },
  headline: {
    fontFamily: typography.fontFamily.serif,
    fontSize: 34,
    lineHeight: 38,
    letterSpacing: -0.6,
    color: PAYWALL_COLORS.textPrimary,
  },
  headlineItalic: {
    fontFamily: typography.fontFamily.serifItalic,
    color: PAYWALL_COLORS.sageInk,
  },
  subhead: {
    marginTop: 18,
    fontFamily: typography.fontFamily.regular,
    fontSize: 15,
    lineHeight: 22,
    color: PAYWALL_COLORS.textSecondary,
    maxWidth: 320,
  },
  features: {
    paddingHorizontal: 32,
    paddingTop: 28,
    gap: 14,
  },
  featureRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
  },
  featureDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: PAYWALL_COLORS.sagePressed,
    marginTop: 8,
  },
  featureText: {
    flex: 1,
  },
  featureTitle: {
    fontFamily: typography.fontFamily.medium,
    fontSize: 14.5,
    lineHeight: 19,
    letterSpacing: -0.1,
    color: PAYWALL_COLORS.textPrimary,
  },
  featureNote: {
    marginTop: 2,
    fontFamily: typography.fontFamily.regular,
    fontSize: 12.5,
    lineHeight: 17,
    color: PAYWALL_COLORS.textTertiary,
  },
  content: {
    paddingBottom: 8,
  },
});
