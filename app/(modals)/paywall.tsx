/**
 * Paywall — Legacy Made Individual
 *
 * Route shell that fetches the offering for a placement (via RC Targeting),
 * reads `offering.metadata.variant`, and delegates to the matching custom
 * paywall component. All variants live in `components/paywall/` and share
 * the chrome + footer primitives. We chose custom components over RC's
 * hosted paywall for pixel-perfect design fidelity; the Customer Center
 * surface still uses RC's hosted UI.
 */

import { useUser } from "@clerk/expo";
import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useRef, useState } from "react";
import { BackHandler, Platform, View } from "react-native";
import Purchases from "react-native-purchases";

import { useApi } from "@/api";
import {
  PaywallComparison,
  PaywallEditorial,
  PaywallPillars,
  type PaywallVariant,
  type PaywallVariantProps,
} from "@/components/paywall";
import { EXTERNAL_LINKS } from "@/constants/links";
import { useUpgradePrompt } from "@/data/UpgradePromptContext";
import { useTierSummariesQuery } from "@/hooks/queries/useTierSummariesQuery";
import { logger } from "@/lib/logger";
import {
  annualSavingsPercent,
  type BillingPeriod,
  DEFAULT_PAYWALL_VARIANT,
  listPlanOptions,
  type PaywallCopy,
  initialPeriod,
  parsePaywallCopy,
  parseVariant,
  placementCopy,
  planLimitsFrom,
  type PlanOption,
} from "@/lib/paywall";
import { resolvePaywallOffering } from "@/lib/paywallOffering";
import { queryKeys } from "@/lib/queryKeys";
import { RC_ENTITLEMENT_INDIVIDUAL } from "@/providers/RevenueCatProvider";

const VARIANTS: Record<
  PaywallVariant,
  React.ComponentType<PaywallVariantProps>
> = {
  editorial: PaywallEditorial,
  comparison: PaywallComparison,
  pillars: PaywallPillars,
};

const { PURCHASES_ERROR_CODE } = Purchases;

/** RC error code from a thrown purchase error, if it is one. */
function purchasesErrorCode(err: unknown): string | undefined {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

const MANAGE_INSTRUCTION =
  Platform.OS === "ios"
    ? "Manage anytime in your Apple ID settings."
    : "Manage anytime in your Google Play account settings.";

export default function PaywallScreen() {
  const { placement } = useLocalSearchParams<{ placement?: string }>();
  const { entitlements } = useApi();
  const queryClient = useQueryClient();
  const { user } = useUser();

  const tiersQuery = useTierSummariesQuery();
  const limits = planLimitsFrom(tiersQuery.data);
  // Who a plan-limit paywall is about, when the person was already named.
  const { paywallSubjectName } = useUpgradePrompt();

  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [selectedPeriod, setSelectedPeriod] = useState<BillingPeriod>("year");
  const [copy, setCopy] = useState<PaywallCopy>({});
  const [variant, setVariant] = useState<PaywallVariant>(
    DEFAULT_PAYWALL_VARIANT,
  );
  const [loadingOfferings, setLoadingOfferings] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [purchasing, setPurchasing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  // Bumped by "Try again" to re-run the offering fetch.
  const [loadAttempt, setLoadAttempt] = useState(0);
  // Synchronous lock: two taps in one frame both see purchasing === false.
  const busyRef = useRef(false);
  // Purchase and sync outlive the screen if it goes away; never navigate then.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const busy = purchasing || restoring;

  // Android back would leave mid-purchase, and the post-purchase replace()
  // would then land on top of the wrong screen. Hold it until we're done.
  useEffect(() => {
    if (!busy) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, [busy]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingOfferings(true);
      setError(null);
      try {
        // Placement-aware fetch with fallback to the current default offering.
        // Targeting rules in the RC dashboard map placement IDs to offerings;
        // each offering's metadata.variant tells us which UI to render.
        const offering = await resolvePaywallOffering(placement);

        if (cancelled) return;

        const options = listPlanOptions(offering);
        if (options.length === 0) {
          setError(
            "Subscriptions aren't available right now. Please try again later.",
          );
        } else {
          const offeringCopy = parsePaywallCopy(offering?.metadata);
          setPlans(options);
          // Annual unless the offering's metadata preselects another plan.
          setSelectedPeriod(initialPeriod(options, offeringCopy.defaultPeriod));
          setVariant(parseVariant(offering?.metadata?.variant));
          setCopy(offeringCopy);
        }
      } catch (err) {
        logger.error("Paywall: getOffering failed", { err, placement });
        if (!cancelled) {
          setError("Couldn't load subscription details. Please try again.");
        }
      } finally {
        if (!cancelled) setLoadingOfferings(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [placement, loadAttempt]);

  const dismiss = () => {
    if (busyRef.current) return;
    if (router.canGoBack()) router.back();
    else router.replace("/(app)");
  };

  // RC confirms the purchase synchronously, but the tier the app reads
  // comes from the backend (driven by the RC webhook). Hand off to the
  // Activating screen, which polls entitlements until the tier flips.
  // After a purchase it then shows the welcome; after a restore it routes
  // home. Replace (not push) so Back can't return to the paywall after the
  // purchase is live.
  const handleActivating = (afterPurchase: boolean) => {
    if (!mountedRef.current) return;
    router.replace(
      afterPurchase
        ? {
            pathname: "/paywall-activating",
            params: { placement: placement ?? "", period: selectedPeriod },
          }
        : "/paywall-activating",
    );
  };

  // Purchase verified and the backend agrees: welcome them, then back to
  // where they were. Replace so Back skips the paywall.
  const showWelcome = () => {
    if (!mountedRef.current) return;
    router.replace({
      pathname: "/paywall-welcome",
      params: { placement: placement ?? "", period: selectedPeriod },
    });
  };

  const selectedPlan =
    plans.find((plan) => plan.period === selectedPeriod) ?? plans[0] ?? null;
  const pkg = selectedPlan?.pkg ?? null;
  const period = selectedPlan?.period ?? selectedPeriod;

  const handlePurchase = async () => {
    // No plans loaded (offline, or no offering): the button retries the load.
    if (plans.length === 0) {
      if (!loadingOfferings) setLoadAttempt((n) => n + 1);
      return;
    }
    if (!pkg || busyRef.current) return;
    busyRef.current = true;
    setError(null);
    setPurchasing(true);
    try {
      const { customerInfo } = await Purchases.purchasePackage(pkg);
      if (
        !customerInfo.entitlements.active[RC_ENTITLEMENT_INDIVIDUAL]?.isActive
      ) {
        // RC said the purchase succeeded but the entitlement isn't visible
        // yet — can happen if the store receipt lands before RC's backend
        // fully processes it, or if entitlement attachment is misconfigured.
        // Never bail silently: the user was charged. Route to the activating
        // screen which polls the backend (fed by the webhook) and surfaces
        // a "contact support" escape hatch if the tier never flips.
        logger.error(
          "Paywall: purchase returned without active entitlement — routing to activating",
          { appUserId: customerInfo.originalAppUserId },
        );
        handleActivating(true);
        return;
      }

      // Force a server-side reconcile against RC's REST view rather than
      // waiting for the webhook. The webhook usually lands in ~1-2s but
      // can lag, and the read-only path was racing it. Sync makes the
      // backend authoritative immediately, so when we invalidate, the
      // plan-entitlements query (which gates feature access) refetches
      // fresh data — no jarring activating-screen swap on the happy path.
      try {
        const fresh = await entitlements.syncEntitlements();
        queryClient.setQueryData(queryKeys.entitlements.current(), fresh);
        queryClient.invalidateQueries({ queryKey: queryKeys.plan.all() });
        queryClient.invalidateQueries({
          queryKey: queryKeys.entitlements.all(),
        });
        showWelcome();
      } catch (syncErr) {
        logger.error("Paywall: entitlements.syncEntitlements failed", {
          err: syncErr,
        });
        handleActivating(true);
      }
    } catch (err) {
      const code = purchasesErrorCode(err);
      // The person closed the store sheet; nothing to say.
      if (code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) return;
      // Another purchase is already open; let that one finish.
      if (code === PURCHASES_ERROR_CODE.OPERATION_ALREADY_IN_PROGRESS_ERROR) {
        return;
      }
      // Android: awaiting payment (e.g. cash or bank approval). Retrying
      // would start a second purchase; the webhook activates it later.
      if (code === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) {
        setError(
          "Your payment is pending. Your plan will unlock as soon as the store confirms it.",
        );
        return;
      }
      logger.error("Paywall: purchase failed", { err });
      setError("Purchase couldn't be completed. Please try again.");
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setPurchasing(false);
    }
  };

  const handleRestore = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setError(null);
    setRestoring(true);
    try {
      const customerInfo = await Purchases.restorePurchases();
      if (
        !customerInfo.entitlements.active[RC_ENTITLEMENT_INDIVIDUAL]?.isActive
      ) {
        setError("No active subscription found to restore.");
        return;
      }

      // Guard against restoring a subscription tied to a different Legacy
      // Made account. `originalAppUserId` is the first app user ID ever
      // associated with the receipt — if it's a real Clerk user ID that
      // doesn't match the signed-in user, the store account (Apple ID /
      // Google account) belongs to someone else's LM account. Anonymous
      // IDs ($RCAnonymousID:…) are safe: they get aliased into the
      // current user on next logIn.
      const originalId = customerInfo.originalAppUserId;
      const isAnonymous = originalId?.startsWith("$RCAnonymousID:");
      if (user?.id && originalId && !isAnonymous && originalId !== user.id) {
        logger.warn("Paywall: restore blocked — cross-user receipt", {
          originalAppUserId: originalId,
          currentUserId: user.id,
        });
        setError(
          "This subscription belongs to a different Legacy Made account. Sign in with that account to restore it.",
        );
        return;
      }

      // RC says the entitlement is active, but our backend might not
      // know yet — restore doesn't always trigger a webhook (e.g. when
      // RC was already in sync with the store). Reconcile against RC's
      // REST view directly so the backend tier reflects reality before
      // we navigate away.
      try {
        const fresh = await entitlements.syncEntitlements();
        queryClient.setQueryData(queryKeys.entitlements.current(), fresh);
        queryClient.invalidateQueries({ queryKey: queryKeys.plan.all() });
        queryClient.invalidateQueries({
          queryKey: queryKeys.entitlements.all(),
        });
        busyRef.current = false;
        if (mountedRef.current) dismiss();
      } catch (syncErr) {
        // Reconcile failed; fall back to the activating screen which
        // will keep polling and offers a manual retry.
        logger.error("Paywall: entitlements.syncEntitlements failed", {
          err: syncErr,
        });
        handleActivating(false);
      }
    } catch (err) {
      logger.error("Paywall: restore failed", { err });
      setError("Restore couldn't be completed. Please try again.");
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setRestoring(false);
    }
  };

  // Price comes from RC's package (store-driven). While offerings are still
  // loading, show a price-free CTA so we never render the wrong currency
  // or an outdated anchor price before the store responds.
  const priceString = selectedPlan?.priceString ?? null;
  const ctaCopy = priceString
    ? `Subscribe for ${priceString} / ${period}`
    : !loadingOfferings && plans.length === 0
      ? "Try again"
      : "Subscribe";
  const disclosure = priceString
    ? `Your subscription renews automatically at ${priceString} / ${period} unless canceled at least 24 hours before the period ends. ${MANAGE_INSTRUCTION}`
    : `Your subscription renews automatically each ${period} unless canceled at least 24 hours before the period ends. ${MANAGE_INSTRUCTION}`;

  const VariantComponent = VARIANTS[variant];

  // Wrapping in a View with flex:1 so the variant's sheet fills the screen
  // even when presented outside a modal (e.g. first-open).
  return (
    <View style={{ flex: 1 }}>
      <VariantComponent
        plans={plans}
        selectedPeriod={period}
        savingsPercent={annualSavingsPercent(plans)}
        // The placement's own wording sits under the offering's, so the
        // dashboard can still replace any line.
        copy={{
          ...placementCopy(placement, {
            subjectName: paywallSubjectName,
            // family_profiles counts plans beyond the first.
            plansIncluded: limits.individual.family_profiles + 1,
          }),
          ...copy,
        }}
        limits={limits}
        onSelectPlan={(next) => {
          setError(null);
          setSelectedPeriod(next);
        }}
        ctaCopy={ctaCopy}
        disclosure={disclosure}
        loading={loadingOfferings}
        purchasing={purchasing}
        restoring={restoring}
        error={error}
        onPurchase={handlePurchase}
        onRestore={handleRestore}
        onDismiss={dismiss}
        onOpenTerms={() =>
          WebBrowser.openBrowserAsync(EXTERNAL_LINKS.termsOfService)
        }
        onOpenPrivacy={() =>
          WebBrowser.openBrowserAsync(EXTERNAL_LINKS.privacyPolicy)
        }
      />
    </View>
  );
}
