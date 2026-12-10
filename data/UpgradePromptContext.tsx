/**
 * UpgradePromptContext - Global context for showing upgrade prompts
 *
 * This allows the UpgradePrompt to be rendered at the root level,
 * above all other modals, while being triggered from anywhere in the app.
 */

import React, { createContext, useCallback, useContext, useState } from "react";

import { useOptionalEntitlements } from "@/data/EntitlementsProvider";
import { paidLimitCopy } from "@/lib/paidLimit";
import { plansIncluded } from "@/lib/quota";

interface UpgradePromptOptions {
  title?: string;
  message?: string;
  onUpgrade?: () => void;
  /**
   * RC Targeting placement identifier (e.g. "info_limit_reached",
   * "pillar_locked_wishes"). Passed through to the paywall route so the
   * right offering + variant is fetched.
   */
  placement?: string;
  /**
   * Set by useUpgradePrompt when the viewer already pays. The prompt then
   * shows an info sheet instead of a paywall selling the plan they have.
   */
  paidPlan?: boolean;
  /**
   * Who the plan being added is for ("Dad"), with the "plan_limit_reached"
   * placement. The paywall works it into its headline.
   */
  subjectName?: string;
}

interface UpgradePromptContextType {
  showUpgradePrompt: (options?: UpgradePromptOptions) => void;
  hideUpgradePrompt: () => void;
  isVisible: boolean;
  options: UpgradePromptOptions;
  /**
   * `subjectName` of the most recent prompt, or null. Kept after the prompt
   * closes, because the paywall opens as the prompt hands off to it. Held
   * here instead of in the paywall's route params so a person's name never
   * reaches navigation logs.
   */
  paywallSubjectName: string | null;
}

const UpgradePromptContext = createContext<UpgradePromptContextType | null>(
  null,
);

export function UpgradePromptProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isVisible, setIsVisible] = useState(false);
  const [options, setOptions] = useState<UpgradePromptOptions>({});
  const [paywallSubjectName, setPaywallSubjectName] = useState<string | null>(
    null,
  );

  const showUpgradePrompt = useCallback((opts?: UpgradePromptOptions) => {
    setOptions(opts ?? {});
    // Every prompt resets it, so a name never carries over to a later paywall.
    setPaywallSubjectName(opts?.subjectName?.trim() || null);
    setIsVisible(true);
  }, []);

  const hideUpgradePrompt = useCallback(() => {
    setIsVisible(false);
    setOptions({});
  }, []);

  return (
    <UpgradePromptContext.Provider
      value={{
        showUpgradePrompt,
        hideUpgradePrompt,
        isVisible,
        options,
        paywallSubjectName,
      }}
    >
      {children}
    </UpgradePromptContext.Provider>
  );
}

export function useUpgradePrompt() {
  const context = useContext(UpgradePromptContext);
  if (!context) {
    throw new Error(
      "useUpgradePrompt must be used within UpgradePromptProvider",
    );
  }
  // The global prompt renders outside EntitlementsProvider, so the viewer's
  // tier is read here, where callers sit inside it, and passed along.
  const entitlements = useOptionalEntitlements();
  // "Paid" only once the viewer's own subscription has loaded; the open
  // plan's entitlements loading or failing says nothing about it.
  const isPaid = entitlements
    ? entitlements.isOwnTierKnown && !entitlements.isFree
    : false;
  const getQuotaInfo = entitlements?.getQuotaInfo;
  const getOwnQuotaInfo = entitlements?.getOwnQuotaInfo;
  const getStorageLimitMB = entitlements?.getStorageLimitMB;
  const { showUpgradePrompt: show } = context;

  const showUpgradePrompt = useCallback(
    (opts?: UpgradePromptOptions) => {
      if (!isPaid) {
        show(opts);
        return;
      }
      const copy = paidLimitCopy(opts?.placement, {
        trustedContactsLimit: getQuotaInfo?.("trusted_contacts")?.limit,
        storageLimitMB: getStorageLimitMB?.(),
        // The plan limit belongs to the viewer's own subscription.
        plansIncluded: plansIncluded(getOwnQuotaInfo?.("family_profiles")),
      });
      show({ ...opts, ...copy, paidPlan: true });
    },
    [isPaid, show, getQuotaInfo, getOwnQuotaInfo, getStorageLimitMB],
  );

  return { ...context, showUpgradePrompt };
}
