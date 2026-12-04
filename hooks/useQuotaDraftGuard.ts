import { nextQuotaBlock, type QuotaBlockPhase } from "@/lib/quotaDraft";
import { useCallback, useEffect, useRef, useState } from "react";

interface QuotaDraftGuardOptions {
  /** True when the page opened to create a new item (not edit a saved one). */
  isNew: boolean;
  /** The page's autosave status; anything but "idle" means typing started. */
  autoSaveStatus: string;
  /** Whether entitlements allow creating one more of this item. */
  allowed: boolean;
  /** Refreshes entitlements from the server. */
  refetchEntitlements: () => void;
  /** Saves the current form contents again, right away. */
  resave: () => void;
}

/**
 * Keeps a new item's draft safe around free-plan limits.
 *
 * - Opening a new item refreshes entitlements, so counts changed on another
 *   device show the limit notice before anything is typed.
 * - `draftStarted` latches once the user has typed, so the page never swaps
 *   the form for the limit notice (which would discard what they wrote).
 * - `markBlocked` is called when the server refuses the create. It refreshes
 *   entitlements, and once the user upgrades the draft is saved again
 *   without them retyping it.
 * - `isBlocked` / `blockedRef` say a refusal is unresolved. Pages hold back
 *   create saves while it's set (each would just be refused again) and ask
 *   before discarding the draft on leave.
 */
export function useQuotaDraftGuard({
  isNew,
  autoSaveStatus,
  allowed,
  refetchEntitlements,
  resave,
}: QuotaDraftGuardOptions) {
  // Latch during render: once typing starts, it stays started.
  const [draftStarted, setDraftStarted] = useState(false);
  if (!draftStarted && autoSaveStatus !== "idle") setDraftStarted(true);

  // Latest callbacks in refs: the provider's refetch changes identity on
  // every render, and these effects must not re-run because of it.
  const refetchRef = useRef(refetchEntitlements);
  const resaveRef = useRef(resave);
  useEffect(() => {
    refetchRef.current = refetchEntitlements;
    resaveRef.current = resave;
  });

  // Refresh once on open (mount only).
  const isNewOnOpen = useRef(isNew).current;
  useEffect(() => {
    if (isNewOnOpen) refetchRef.current();
  }, [isNewOnOpen]);

  // State for rendering; the ref for listeners and form subscriptions, which
  // need the current value without re-subscribing.
  const [phase, setPhase] = useState<QuotaBlockPhase>("none");
  const blockedRef = useRef(false);
  useEffect(() => {
    const next = nextQuotaBlock(phase, allowed);
    if (next.phase !== phase) setPhase(next.phase);
    if (next.resave) {
      blockedRef.current = false;
      resaveRef.current();
    }
  }, [phase, allowed]);

  const markBlocked = useCallback(() => {
    blockedRef.current = true;
    setPhase("blocked");
    refetchRef.current();
  }, []);

  return {
    draftStarted,
    isBlocked: phase !== "none",
    blockedRef,
    markBlocked,
  };
}
