/**
 * Paywall Welcome
 *
 * The moment after a verified purchase: confirms it went through, names the
 * plan and its renewal, recaps what's now unlocked, and sends the person back
 * to what they were doing. Shown only once the backend reports the paid tier
 * (from the paywall, or from the Activating screen when the webhook lagged).
 */
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Purchases from "react-native-purchases";
import Animated, { FadeIn, FadeInDown, ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmphasisText } from "@/components/paywall/shared/EmphasisText";
import { limitPhrase, plansPhrase } from "@/components/paywall/shared/features";
import { PAYWALL_COLORS } from "@/components/paywall/shared/tokens";
import { typography } from "@/constants/theme";
import { useTierSummariesQuery } from "@/hooks/queries/useTierSummariesQuery";
import { logger } from "@/lib/logger";
import {
  type BillingPeriod,
  parsePaywallCopy,
  planLimitsFrom,
  welcomeContinueLabel,
  welcomePlanLine,
  type WelcomeCopy,
} from "@/lib/paywall";
import { resolvePaywallOffering } from "@/lib/paywallOffering";
import { RC_ENTITLEMENT_INDIVIDUAL } from "@/providers/RevenueCatProvider";

/**
 * The check badge pops in: it grows from nothing, overshoots full size by about
 * 10% once, and settles. Damping ratio 0.6 gives that single pop; Reanimated 4's
 * stiffer default spring made the old `.damping(14)` overshoot by about 70% and
 * keep bouncing. The scroll content's side padding leaves room for the overshoot.
 */
const BADGE_ENTERING = ZoomIn.springify(600).dampingRatio(0.6).delay(100);

/** How long the screen waits for the offering's wording before using its own. */
const COPY_FALLBACK_MS = 1500;

const MANAGE_NOTE =
  "You can manage your subscription anytime from your account.";

/** Built-in wording; each line can be replaced by the offering's `welcome`. */
const DEFAULT_WELCOME: Required<WelcomeCopy> = {
  eyebrow: "Subscription confirmed",
  headline: "You\u2019re all *set.*",
  body: "Thank you. Everything is unlocked, so the people you love will find it all exactly where you left it.",
};

export default function PaywallWelcomeScreen() {
  const insets = useSafeAreaInsets();
  const { placement, period } = useLocalSearchParams<{
    placement?: string;
    period?: BillingPeriod;
  }>();
  const tiersQuery = useTierSummariesQuery();
  const pro = planLimitsFrom(tiersQuery.data).individual;
  const [planLine, setPlanLine] = useState<string | null>(null);
  // null until the offering's wording is known, so defaults never flash
  // before an override replaces them.
  const [copy, setCopy] = useState<Required<WelcomeCopy> | null>(null);

  // The offering the person bought from may reword this screen. The screen
  // stays empty until the wording is known, so a slow lookup falls back to the
  // built-in wording after a moment; whichever arrives first is kept.
  useEffect(() => {
    let cancelled = false;
    const fallback = setTimeout(
      () => setCopy((current) => current ?? DEFAULT_WELCOME),
      COPY_FALLBACK_MS,
    );
    resolvePaywallOffering(placement || undefined)
      .then((offering) => parsePaywallCopy(offering?.metadata).welcome)
      .catch((err) => {
        logger.warn("PaywallWelcome: offering lookup failed", { err });
        return undefined;
      })
      .then((welcome) => {
        if (cancelled) return;
        clearTimeout(fallback);
        setCopy((current) => current ?? { ...DEFAULT_WELCOME, ...welcome });
      });
    return () => {
      cancelled = true;
      clearTimeout(fallback);
    };
  }, [placement]);

  // Renewal date from RevenueCat's verified entitlement. Best effort: the
  // screen reads fine without it.
  useEffect(() => {
    let cancelled = false;
    Purchases.getCustomerInfo()
      .then((info) => {
        const entitlement = info.entitlements.active[RC_ENTITLEMENT_INDIVIDUAL];
        if (cancelled || !entitlement) return;
        setPlanLine(
          welcomePlanLine(
            period,
            entitlement.expirationDate,
            entitlement.willRenew,
          ),
        );
      })
      .catch((err) =>
        logger.warn("PaywallWelcome: getCustomerInfo failed", { err }),
      );
    return () => {
      cancelled = true;
    };
  }, [period]);

  // Back to the screen that opened the paywall, now unlocked.
  const handleContinue = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/(app)");
  };

  const unlocked = [
    limitPhrase("entries", pro.entries, "important information items"),
    limitPhrase("wishes", pro.wishes, "wishes & guidance pages"),
    limitPhrase("legacy_messages", pro.legacy_messages, "legacy messages"),
    limitPhrase("trusted_contacts", pro.trusted_contacts, "trusted contacts"),
    limitPhrase("storage_mb", pro.storage_mb, "secure storage"),
    plansPhrase(pro.family_profiles),
  ];

  // Hold the screen until its wording is known. Mounting the badge and card
  // first made both jump down when the headline arrived mid-entrance.
  if (!copy) return <View style={styles.container} />;

  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top, paddingBottom: insets.bottom + 16 },
      ]}
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View
          entering={BADGE_ENTERING}
          style={styles.badge}
          accessible={false}
        >
          <Ionicons name="checkmark" size={36} color={PAYWALL_COLORS.white} />
        </Animated.View>

        <Animated.View entering={FadeInDown.duration(400).delay(250)}>
          <Text style={styles.eyebrow}>{copy.eyebrow}</Text>
          <EmphasisText
            text={copy.headline}
            style={styles.title}
            emphasisStyle={styles.titleAccent}
            accessibilityRole="header"
          />
          <Text style={styles.lede}>{copy.body}</Text>
        </Animated.View>

        <Animated.View
          entering={FadeIn.duration(400).delay(450)}
          style={styles.card}
        >
          <Text style={styles.cardLabel}>Now included</Text>
          {unlocked.map((line) => (
            <View key={line} style={styles.row}>
              <View style={styles.rowCheck}>
                <Ionicons
                  name="checkmark"
                  size={13}
                  color={PAYWALL_COLORS.white}
                />
              </View>
              <Text style={styles.rowText}>{line}</Text>
            </View>
          ))}
        </Animated.View>

        <Animated.View entering={FadeIn.duration(400).delay(600)}>
          {/* Its line is kept while the renewal date loads, so it can't shift
              the screen when it arrives. */}
          <Text
            style={styles.planLine}
            accessibilityElementsHidden={!planLine}
            importantForAccessibility={
              planLine ? "auto" : "no-hide-descendants"
            }
          >
            {planLine ?? " "}
          </Text>
          <Text style={styles.manage}>{MANAGE_NOTE}</Text>
        </Animated.View>
      </ScrollView>

      <Animated.View
        entering={FadeIn.duration(400).delay(700)}
        style={styles.footer}
      >
        <Pressable
          onPress={handleContinue}
          accessibilityRole="button"
          style={({ pressed }) => [styles.cta, pressed && styles.ctaPressed]}
        >
          <Text style={styles.ctaText}>{welcomeContinueLabel(placement)}</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: PAYWALL_COLORS.bg,
  },
  // Side padding lives inside the scroll view (not on the container) so the
  // badge's pop isn't clipped at the scroll view's edge.
  scroll: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  footer: {
    paddingHorizontal: 24,
  },
  badge: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: PAYWALL_COLORS.sage,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 28,
  },
  eyebrow: {
    fontFamily: typography.fontFamily.medium,
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 2,
    color: PAYWALL_COLORS.sagePressed,
    marginBottom: 12,
  },
  title: {
    fontFamily: typography.fontFamily.serif,
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -0.6,
    color: PAYWALL_COLORS.textPrimary,
  },
  titleAccent: {
    fontFamily: typography.fontFamily.serifItalic,
    color: PAYWALL_COLORS.sageInk,
  },
  lede: {
    fontFamily: typography.fontFamily.regular,
    fontSize: 15,
    lineHeight: 23,
    color: PAYWALL_COLORS.textSecondary,
    marginTop: 14,
  },
  card: {
    marginTop: 28,
    padding: 20,
    borderRadius: 18,
    backgroundColor: PAYWALL_COLORS.surface,
    borderWidth: 1,
    borderColor: PAYWALL_COLORS.line,
    gap: 14,
  },
  cardLabel: {
    fontFamily: typography.fontFamily.medium,
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1.6,
    color: PAYWALL_COLORS.textTertiary,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  rowCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: PAYWALL_COLORS.sagePressed,
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: {
    flex: 1,
    fontFamily: typography.fontFamily.medium,
    fontSize: 14.5,
    color: PAYWALL_COLORS.textPrimary,
  },
  planLine: {
    fontFamily: typography.fontFamily.regular,
    fontSize: 14,
    color: PAYWALL_COLORS.textSecondary,
    textAlign: "center",
    marginTop: 24,
  },
  manage: {
    fontFamily: typography.fontFamily.regular,
    fontSize: 12.5,
    color: PAYWALL_COLORS.textTertiary,
    textAlign: "center",
    marginTop: 6,
  },
  cta: {
    minHeight: 54,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 27,
    backgroundColor: PAYWALL_COLORS.sage,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaPressed: {
    backgroundColor: PAYWALL_COLORS.sagePressed,
  },
  ctaText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: 17,
    color: PAYWALL_COLORS.white,
  },
});
