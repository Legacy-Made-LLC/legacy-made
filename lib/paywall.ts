import type {
  PurchasesOffering,
  PurchasesPackage,
} from "react-native-purchases";

import type { QuotaFeature, TierSummary } from "@/api/types";
import type { PaywallVariant } from "@/components/paywall";
import { formatStorageMB } from "@/lib/entitlementHelpers";

export const PAYWALL_VARIANTS: readonly PaywallVariant[] = [
  "editorial",
  "comparison",
  "pillars",
] as const;

export const DEFAULT_PAYWALL_VARIANT: PaywallVariant = "editorial";

const VARIANT_SET = new Set<string>(PAYWALL_VARIANTS);

/**
 * Coerce an RC `offering.metadata.variant` value into a known variant.
 * Falls back to the default for unknown strings, non-strings, or
 * inherited-property names like `toString`.
 */
export function parseVariant(raw: unknown): PaywallVariant {
  if (typeof raw !== "string") return DEFAULT_PAYWALL_VARIANT;
  return VARIANT_SET.has(raw)
    ? (raw as PaywallVariant)
    : DEFAULT_PAYWALL_VARIANT;
}

export type BillingPeriod = "year" | "month";

/** One plan the paywall offers, as the store prices it. */
export interface PlanOption {
  pkg: PurchasesPackage;
  period: BillingPeriod;
  /** Localized store price, e.g. "$29.99". */
  priceString: string;
  /** Annual only: the localized monthly equivalent, e.g. "$2.49". */
  perMonthString: string | null;
}

/**
 * List the Individual plans an RC offering sells, annual first.
 *
 * - Annual is the main offer; monthly is shown as the smaller choice.
 * - Either may be missing (an offering mid-setup), so callers get 0–2 plans.
 *
 * @param offering the RC offering resolved for this placement, or null
 * @returns plans in display order
 */
export function listPlanOptions(
  offering: PurchasesOffering | null | undefined,
): PlanOption[] {
  const plans: PlanOption[] = [];
  if (offering?.annual) {
    plans.push({
      pkg: offering.annual,
      period: "year",
      priceString: offering.annual.product.priceString,
      perMonthString: offering.annual.product.pricePerMonthString ?? null,
    });
  }
  if (offering?.monthly) {
    plans.push({
      pkg: offering.monthly,
      period: "month",
      priceString: offering.monthly.product.priceString,
      perMonthString: null,
    });
  }
  return plans;
}

/**
 * Whole-percent saving of the annual plan over twelve monthly payments.
 *
 * Rounds down so the paywall never overstates it ($29.99 vs $2.99 → 16).
 *
 * @param plans the offering's plans, from listPlanOptions
 * @returns the saving, or null without both plans or when under 1%
 */
export function annualSavingsPercent(plans: PlanOption[]): number | null {
  const annual = plans.find((p) => p.period === "year");
  const monthly = plans.find((p) => p.period === "month");
  if (!annual || !monthly) return null;
  // Whole cents, so float error can't shave a point off an exact saving
  const annualCents = Math.round(annual.pkg.product.price * 100);
  const yearOfMonthlyCents = Math.round(monthly.pkg.product.price * 100) * 12;
  if (!(yearOfMonthlyCents > 0)) return null;
  const percent = Math.floor(
    ((yearOfMonthlyCents - annualCents) * 100) / yearOfMonthlyCents,
  );
  return percent >= 1 ? percent : null;
}

/**
 * Paywall wording the RC dashboard can override per offering, through the
 * offering's metadata. Anything missing keeps the variant's built-in copy.
 *
 * Metadata keys: `eyebrow`, `headline`, `headline_emphasis` (the italic tail
 * of the headline), `subhead`, `price_note` (a line above the plans, e.g.
 * "Lock in $29.99 for as long as you stay subscribed").
 */
export interface PaywallCopy {
  eyebrow?: string;
  headline?: string;
  headlineEmphasis?: string;
  subhead?: string;
  priceNote?: string;
}

/** Longest metadata string the paywall will show; longer values are ignored. */
const MAX_COPY_LENGTH = 240;

/**
 * Read the wording overrides from an offering's metadata.
 * Ignores non-strings, blanks and over-long values rather than showing them.
 * @param metadata `offering.metadata`, which the dashboard edits freely
 */
export function parsePaywallCopy(metadata: unknown): PaywallCopy {
  if (!metadata || typeof metadata !== "object") return {};
  const read = (key: string): string | undefined => {
    if (!Object.prototype.hasOwnProperty.call(metadata, key)) return undefined;
    const value = (metadata as Record<string, unknown>)[key];
    if (typeof value !== "string") return undefined;
    const trimmed = value.trim();
    return trimmed && trimmed.length <= MAX_COPY_LENGTH ? trimmed : undefined;
  };
  const copy: PaywallCopy = {
    eyebrow: read("eyebrow"),
    headline: read("headline"),
    headlineEmphasis: read("headline_emphasis"),
    subhead: read("subhead"),
    priceNote: read("price_note"),
  };
  return Object.fromEntries(
    Object.entries(copy).filter(([, v]) => v !== undefined),
  ) as PaywallCopy;
}

/**
 * Free and Individual limits to show while GET /entitlements/tiers loads, or
 * if it fails. Keep in step with the API's TIER_CONFIG.
 */
export const FALLBACK_TIERS: TierSummary[] = [
  {
    tier: "free",
    name: "Free",
    pillars: ["important_info", "wishes", "messages", "family_access"],
    quotas: {
      entries: 5,
      wishes: 3,
      legacy_messages: 2,
      trusted_contacts: 1,
      family_profiles: 0,
      storage_mb: 500,
    },
  },
  {
    tier: "individual",
    name: "Individual",
    pillars: ["important_info", "wishes", "messages", "family_access"],
    quotas: {
      entries: -1,
      wishes: -1,
      legacy_messages: -1,
      trusted_contacts: 3,
      family_profiles: 0,
      storage_mb: 10240,
    },
  },
];

/** Free and Individual limits, the two columns every paywall compares. */
export interface PlanLimits {
  free: Record<QuotaFeature, number>;
  individual: Record<QuotaFeature, number>;
}

/**
 * Pick the Free and Individual quotas out of the API's tier list.
 * Falls back per tier, so a partial answer still renders sensible numbers.
 * @param tiers GET /entitlements/tiers, or undefined while loading
 */
export function planLimitsFrom(tiers: TierSummary[] | undefined): PlanLimits {
  const quotasOf = (tier: "free" | "individual") =>
    tiers?.find((t) => t.tier === tier)?.quotas ??
    FALLBACK_TIERS.find((t) => t.tier === tier)!.quotas;
  return { free: quotasOf("free"), individual: quotasOf("individual") };
}

/**
 * Show a quota as paywall copy.
 * @param feature which quota; storage is MB, the rest are counts
 * @param limit the quota, -1 for unlimited
 * @returns e.g. "Unlimited", "3", "10 GB"
 */
export function formatLimit(feature: QuotaFeature, limit: number): string {
  if (limit < 0) return "Unlimited";
  if (feature === "storage_mb") return formatStorageMB(limit);
  return String(limit);
}

/**
 * The plan line on the post-purchase welcome, e.g. "Your annual plan renews
 * December 4, 2027." Built from RevenueCat's verified entitlement.
 * @param period the plan just bought, when known
 * @param expirationDate the entitlement's ISO expiration, or null if lifetime
 * @param willRenew whether the store will renew it
 * @returns null when there's nothing reliable to say
 */
export function welcomePlanLine(
  period: BillingPeriod | undefined,
  expirationDate: string | null | undefined,
  willRenew: boolean,
): string | null {
  const plan =
    period === "year"
      ? "annual plan"
      : period === "month"
        ? "monthly plan"
        : "plan";
  if (!expirationDate) return null;
  const date = new Date(expirationDate);
  if (Number.isNaN(date.getTime())) return null;
  const day = date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  return willRenew
    ? `Your ${plan} renews ${day}.`
    : `Your ${plan} is active until ${day}.`;
}

/**
 * The welcome's button, pointing back at what the person was doing when
 * they hit the paywall.
 * @param placement the paywall placement that led to the purchase
 */
export function welcomeContinueLabel(placement: string | undefined): string {
  switch (placement) {
    case "wishes_limit_reached":
    case "pillar_locked_wishes":
      return "Continue to your wishes";
    case "messages_limit_reached":
    case "pillar_locked_messages":
      return "Continue to your messages";
    case "info_limit_reached":
      return "Continue to your information";
    case "trusted_limit_reached":
    case "pillar_locked_trusted":
      return "Continue to your family";
    case "storage_limit":
      return "Continue to your files";
    default:
      return "Continue";
  }
}
