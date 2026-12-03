import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { typography } from "@/constants/theme";

import { freeIncludes, limitPhrase } from "./shared/features";
import { PaywallChrome } from "./shared/PaywallChrome";
import { PaywallFooter } from "./shared/PaywallFooter";
import { PAYWALL_COLORS } from "./shared/tokens";
import type { PaywallVariantProps } from "./shared/types";

interface Feature {
  title: string;
  note: string;
}

/** The four reasons to upgrade, worded from the API's limits. */
function featuresFor(limits: PaywallVariantProps["limits"]): Feature[] {
  const pro = limits.individual;
  const withFree = (note: string, free: string | null) =>
    free ? `${note} ${free}` : note;
  return [
    {
      title: limitPhrase("entries", pro.entries, "important information items"),
      note: withFree(
        "Accounts, documents, contacts.",
        freeIncludes("entries", limits),
      ),
    },
    {
      title: limitPhrase("wishes", pro.wishes, "wishes & guidance pages"),
      note: withFree(
        "Preferences, directives, and decisions.",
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
        "Letters, audio, and video for the people who matter.",
        freeIncludes("legacy_messages", limits),
      ),
    },
    {
      title: limitPhrase("storage_mb", pro.storage_mb, "secure storage"),
      note: `For deeds, scans, and family photos. ${limitPhrase(
        "trusted_contacts",
        pro.trusted_contacts,
        "trusted contacts",
      )}.`,
    },
  ];
}

export function PaywallEditorial(props: PaywallVariantProps) {
  const insets = useSafeAreaInsets();
  const { copy } = props;
  const features = featuresFor(props.limits);
  const hasCustomHeadline = copy.headline !== undefined;

  return (
    <View style={[styles.sheet, { paddingTop: insets.top }]}>
      <PaywallChrome onDismiss={props.onDismiss} />

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <Text style={styles.eyebrow}>
            {copy.eyebrow ?? "Legacy Made · Individual"}
          </Text>
          <Text style={styles.headline}>
            {hasCustomHeadline ? copy.headline : "A quiet gift for"}
            {hasCustomHeadline && !copy.headlineEmphasis ? null : "\n"}
            <Text style={styles.headlineItalic}>
              {hasCustomHeadline
                ? copy.headlineEmphasis
                : "the people you love."}
            </Text>
          </Text>
          <Text style={styles.subhead}>
            {copy.subhead ??
              "You\u2019ve been organizing what matters. Individual removes the limits, so your people find everything exactly where you left it."}
          </Text>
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
      </ScrollView>

      <PaywallFooter
        {...props}
        priceNote={copy.priceNote}
        bottomInset={insets.bottom}
      />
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
    paddingTop: 32,
  },
  eyebrow: {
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
  scroll: {
    flex: 1,
  },
  content: {
    paddingBottom: 8,
  },
});
