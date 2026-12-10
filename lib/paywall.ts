import type {
  PurchasesOffering,
  PurchasesPackage,
} from "react-native-purchases";

import type { QuotaFeature, TierSummary } from "@/api/types";
import type { PaywallVariant } from "@/components/paywall";
import { formatStorageMB } from "@/lib/entitlementHelpers";
import { possessive } from "@/lib/planDisplay";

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

/** The paid plan's customer-facing name until an offering sets `plan_name`. */
export const DEFAULT_PLAN_NAME = "Individual";

/** Wording for one feature row, overridable per offering. */
export interface FeatureCopy {
  /** Section name: the pillars title and the comparison row label. */
  label?: string;
  /** Short description under the row (editorial and pillars). */
  note?: string;
}

/** Wording for the post-purchase welcome, overridable per offering. */
export interface WelcomeCopy {
  eyebrow?: string;
  /** Supports `*emphasis*`, like the paywall headline. */
  headline?: string;
  body?: string;
}

/**
 * Paywall wording the RC dashboard can override per offering, through the
 * offering's metadata. Anything missing keeps the variant's built-in copy,
 * so a change here ships instantly with no app release.
 *
 * One exception: on the plan-limit paywall the headline and subhead are the
 * app's own and win over the offering's (see paywallCopyFor).
 *
 * Metadata keys (all optional):
 * - `plan_name`: what customers see the paid plan called, e.g. "Individual".
 * - `eyebrow`, `headline`, `subhead`: the hero. `headline` marks its accent
 *   words with asterisks: "Finish every *section* you've started."
 * - `price_note`: a line above the plans, e.g. "Lock in $29.99 for as long
 *   as you stay subscribed".
 * - `default_period`: `"year"` or `"month"`, the plan preselected.
 * - `features`: per-feature `{ "label", "note" }`, keyed by quota feature
 *   (`entries`, `wishes`, `legacy_messages`, `trusted_contacts`,
 *   `family_profiles` for plans, `storage_mb`).
 * - `welcome`: `{ "eyebrow", "headline", "body" }` for the screen after a
 *   purchase from this offering.
 */
export interface PaywallCopy {
  planName?: string;
  eyebrow?: string;
  headline?: string;
  subhead?: string;
  priceNote?: string;
  defaultPeriod?: BillingPeriod;
  features?: Partial<Record<QuotaFeature, FeatureCopy>>;
  welcome?: WelcomeCopy;
}

/** Longest metadata string the paywall will show; longer values are ignored. */
const MAX_COPY_LENGTH = 240;
/** Plan names appear in tight spots (a table header, the plan picker). */
const MAX_PLAN_NAME_LENGTH = 32;

const QUOTA_FEATURES: readonly QuotaFeature[] = [
  "entries",
  "wishes",
  "legacy_messages",
  "trusted_contacts",
  "family_profiles",
  "storage_mb",
];

/** Own property of a plain object, or undefined (never a prototype name). */
function ownValue(source: unknown, key: string): unknown {
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    return undefined;
  }
  return Object.prototype.hasOwnProperty.call(source, key)
    ? (source as Record<string, unknown>)[key]
    : undefined;
}

/** A trimmed, non-blank string within `maxLength`, else undefined. */
function readString(
  source: unknown,
  key: string,
  maxLength = MAX_COPY_LENGTH,
): string | undefined {
  const value = ownValue(source, key);
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= maxLength ? trimmed : undefined;
}

/** Drop undefined fields, and return undefined when nothing is left. */
function compact<T extends object>(value: T): T | undefined {
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  return entries.length ? (Object.fromEntries(entries) as T) : undefined;
}

/**
 * Read the wording overrides from an offering's metadata.
 * Ignores non-strings, blanks, over-long values and unknown keys rather than
 * showing them, so a dashboard typo falls back to the built-in copy.
 * @param metadata `offering.metadata`, which the dashboard edits freely
 */
export function parsePaywallCopy(metadata: unknown): PaywallCopy {
  const period = ownValue(metadata, "default_period");
  const featuresRaw = ownValue(metadata, "features");
  const welcomeRaw = ownValue(metadata, "welcome");

  const features = compact(
    Object.fromEntries(
      QUOTA_FEATURES.map((feature) => {
        const entry = ownValue(featuresRaw, feature);
        return [
          feature,
          compact<FeatureCopy>({
            label: readString(entry, "label"),
            note: readString(entry, "note"),
          }),
        ];
      }),
    ) as Partial<Record<QuotaFeature, FeatureCopy>>,
  );

  return (
    compact<PaywallCopy>({
      planName: readString(metadata, "plan_name", MAX_PLAN_NAME_LENGTH),
      eyebrow: readString(metadata, "eyebrow"),
      headline: readString(metadata, "headline"),
      subhead: readString(metadata, "subhead"),
      priceNote: readString(metadata, "price_note"),
      defaultPeriod:
        period === "year" || period === "month" ? period : undefined,
      features,
      welcome: compact<WelcomeCopy>({
        eyebrow: readString(welcomeRaw, "eyebrow"),
        headline: readString(welcomeRaw, "headline"),
        body: readString(welcomeRaw, "body"),
      }),
    }) ?? {}
  );
}

/**
 * Placement for an account that asks to add a plan it has no room for.
 * Map it to an offering in RC Targeting like the other `*_limit_reached`
 * placements.
 */
export const PLAN_LIMIT_PLACEMENT = "plan_limit_reached";

/** What the app knows when it opens the paywall for a placement. */
export interface PlacementContext {
  /** Who the plan being added is for ("Dad"), when the person was named */
  subjectName?: string | null;
  /** Plans Individual includes, counting the first; null when unknown */
  plansIncluded?: number | null;
}

/**
 * Built-in wording for a placement. Only the plan limit has its own; other
 * placements use the offering's wording or each variant's defaults.
 *
 * @param placement the paywall placement, e.g. "plan_limit_reached"
 * @param context names and numbers to work into the wording
 * @returns the fields the placement words itself; empty for the others
 */
export function placementCopy(
  placement: string | undefined,
  context: PlacementContext = {},
): PaywallCopy {
  if (placement !== PLAN_LIMIT_PLACEMENT) return {};

  // "*" marks the accent in a headline, so a name can't carry one.
  const name = context.subjectName?.replace(/\*/g, "").trim();
  const count = context.plansIncluded;
  return {
    headline: name
      ? `Add *${possessive(name)} plan* too.`
      : "Room for *another plan.*",
    subhead:
      count && count > 1
        ? `Each person gets a plan of their own. Upgrading gives you up to ${count} plans, all in your account.`
        : "Each person gets a plan of their own. Upgrading makes room for more, all in your account.",
  };
}

/**
 * The wording a paywall shows: the offering's, with the placement's own
 * lines on top.
 *
 * The placement wins because it knows why the paywall opened ("Add Dad's
 * plan too."), and an offering's headline is written for every placement
 * that shows it. A general headline set on the dashboard would otherwise
 * replace the one line that says the paywall is about plans.
 *
 * @param offeringCopy wording from the offering's metadata
 * @param placement the paywall placement, e.g. "plan_limit_reached"
 * @param context names and numbers for the placement's wording
 */
export function paywallCopyFor(
  offeringCopy: PaywallCopy,
  placement: string | undefined,
  context: PlacementContext = {},
): PaywallCopy {
  return { ...offeringCopy, ...placementCopy(placement, context) };
}

/** One run of headline text, either plain or the italic accent. */
export interface EmphasisSegment {
  text: string;
  emphasis: boolean;
}

/**
 * Split light markup into plain and accented runs: `*word*` is the accent.
 *
 * - Lets the dashboard place the italic accent anywhere in a headline.
 * - An unpaired asterisk stays literal, so a typo never hides words.
 * - Empty `**` pairs are dropped.
 *
 * @param text headline copy, e.g. "Finish every *section* you've started."
 * @returns runs in order; plain text alone becomes one plain run
 */
export function parseEmphasis(text: string): EmphasisSegment[] {
  const segments: EmphasisSegment[] = [];
  const pattern = /\*([^*]*)\*/g;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), emphasis: false });
    }
    if (match[1]) segments.push({ text: match[1], emphasis: true });
    cursor = start + match[0].length;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), emphasis: false });
  }
  return segments;
}

/**
 * Preselect the offering's `default_period` when it sells that plan,
 * otherwise the first plan (annual).
 * @param plans from listPlanOptions, annual first
 * @param preferred `copy.defaultPeriod`
 */
export function initialPeriod(
  plans: PlanOption[],
  preferred: BillingPeriod | undefined,
): BillingPeriod {
  const match = plans.find((plan) => plan.period === preferred);
  return (match ?? plans[0])?.period ?? "year";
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
      family_profiles: 2,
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
 * Falls back per tier and per quota, so a partial answer (a tier left out,
 * or a quota an older API doesn't send) still gives a number for each.
 * @param tiers GET /entitlements/tiers, or undefined while loading
 */
export function planLimitsFrom(tiers: TierSummary[] | undefined): PlanLimits {
  const quotasOf = (tier: "free" | "individual") => {
    const bundled = FALLBACK_TIERS.find((t) => t.tier === tier)!.quotas;
    // Typed as partial: the API's answer isn't checked against the type.
    const sent: Partial<Record<QuotaFeature, number>> =
      tiers?.find((t) => t.tier === tier)?.quotas ?? {};
    const quotas = { ...bundled };
    for (const feature of QUOTA_FEATURES) {
      const limit = sent[feature];
      if (typeof limit === "number" && Number.isFinite(limit)) {
        quotas[feature] = limit;
      }
    }
    return quotas;
  };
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
 * The subscription line on the post-purchase welcome, e.g. "Your annual
 * subscription renews December 4, 2027." Built from RevenueCat's verified
 * entitlement. It says "subscription": on screens that also list plans,
 * "plan" means one person's plan.
 * @param period the billing period just bought, when known
 * @param expirationDate the entitlement's ISO expiration, or null if lifetime
 * @param willRenew whether the store will renew it
 * @returns null when there's nothing reliable to say
 */
export function welcomePlanLine(
  period: BillingPeriod | undefined,
  expirationDate: string | null | undefined,
  willRenew: boolean,
): string | null {
  const subscription =
    period === "year"
      ? "annual subscription"
      : period === "month"
        ? "monthly subscription"
        : "subscription";
  if (!expirationDate) return null;
  const date = new Date(expirationDate);
  if (Number.isNaN(date.getTime())) return null;
  const day = date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  return willRenew
    ? `Your ${subscription} renews ${day}.`
    : `Your ${subscription} is active until ${day}.`;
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
    case PLAN_LIMIT_PLACEMENT:
      return "Continue to your plans";
    default:
      return "Continue";
  }
}
