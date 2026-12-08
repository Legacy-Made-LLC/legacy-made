/**
 * UpgradePromptContext - Global context for showing upgrade prompts
 *
 * This allows the UpgradePrompt to be rendered at the root level,
 * above all other modals, while being triggered from anywhere in the app.
 */

import React, { createContext, useCallback, useContext, useState } from 'react';

import { useOptionalEntitlements } from '@/data/EntitlementsProvider';
import { paidLimitCopy } from '@/lib/paidLimit';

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
}

interface UpgradePromptContextType {
  showUpgradePrompt: (options?: UpgradePromptOptions) => void;
  hideUpgradePrompt: () => void;
  isVisible: boolean;
  options: UpgradePromptOptions;
}

const UpgradePromptContext = createContext<UpgradePromptContextType | null>(null);

export function UpgradePromptProvider({ children }: { children: React.ReactNode }) {
  const [isVisible, setIsVisible] = useState(false);
  const [options, setOptions] = useState<UpgradePromptOptions>({});

  const showUpgradePrompt = useCallback((opts?: UpgradePromptOptions) => {
    setOptions(opts ?? {});
    setIsVisible(true);
  }, []);

  const hideUpgradePrompt = useCallback(() => {
    setIsVisible(false);
    setOptions({});
  }, []);

  return (
    <UpgradePromptContext.Provider
      value={{ showUpgradePrompt, hideUpgradePrompt, isVisible, options }}
    >
      {children}
    </UpgradePromptContext.Provider>
  );
}

export function useUpgradePrompt() {
  const context = useContext(UpgradePromptContext);
  if (!context) {
    throw new Error('useUpgradePrompt must be used within UpgradePromptProvider');
  }
  // The global prompt renders outside EntitlementsProvider, so the viewer's
  // tier is read here, where callers sit inside it, and passed along.
  const entitlements = useOptionalEntitlements();
  const isPaid = entitlements
    ? !entitlements.isLoading && !entitlements.isFree
    : false;
  const getQuotaInfo = entitlements?.getQuotaInfo;
  const getStorageLimitMB = entitlements?.getStorageLimitMB;
  const { showUpgradePrompt: show } = context;

  const showUpgradePrompt = useCallback(
    (opts?: UpgradePromptOptions) => {
      if (!isPaid) {
        show(opts);
        return;
      }
      const copy = paidLimitCopy(opts?.placement, {
        trustedContactsLimit: getQuotaInfo?.('trusted_contacts')?.limit,
        storageLimitMB: getStorageLimitMB?.(),
      });
      show({ ...opts, ...copy, paidPlan: true });
    },
    [isPaid, show, getQuotaInfo, getStorageLimitMB],
  );

  return { ...context, showUpgradePrompt };
}
