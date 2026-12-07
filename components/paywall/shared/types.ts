import type {
  BillingPeriod,
  PaywallCopy,
  PlanLimits,
  PlanOption,
} from "@/lib/paywall";

export type PaywallVariant = "editorial" | "comparison" | "pillars";

export interface PaywallVariantProps {
  /** Plans the offering sells, annual first. Empty while loading. */
  plans: PlanOption[];
  /** The plan the CTA buys. Annual unless the user picked monthly. */
  selectedPeriod: BillingPeriod;
  /** Annual's saving over twelve monthly payments, or null to hide it. */
  savingsPercent: number | null;
  /** Wording overrides from the offering's metadata. */
  copy: PaywallCopy;
  /** Free and Individual limits from the API (or the bundled fallback). */
  limits: PlanLimits;
  ctaCopy: string;
  disclosure: string;
  loading: boolean;
  purchasing: boolean;
  restoring: boolean;
  error: string | null;
  onSelectPlan: (period: BillingPeriod) => void;
  onPurchase: () => void;
  onRestore: () => void;
  onDismiss: () => void;
  onOpenTerms: () => void;
  onOpenPrivacy: () => void;
}
