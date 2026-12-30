/**
 * The contact typed during onboarding, on its way to the new account's plan.
 *
 * Why it is held here and not in React state: signing in remounts everything
 * under KeyValueProvider (it shows a loader while it prepares the account's
 * storage). State in OnboardingProvider was reset by that, so the contact was
 * gone before the plan could take it. This module lives outside the tree.
 *
 * - Kept in memory only. It holds someone's name, phone and email, and
 *   nothing on the device could encrypt it before the account exists.
 * - Tagged with the account it was typed for, so it can't land on another
 *   account that signs in on the same device.
 *
 * Free of React so it can be unit tested.
 */

import type { PendingContact } from "@/data/OnboardingContext";

/** The parts of Clerk's Apple and Google sign-in results used here. */
export interface SocialSignInOutcome {
  /** The session the flow ended with; null when it was canceled */
  createdSessionId: string | null;
  /** Clerk's sign-up attempt; it carries a session only for a new account */
  signUp?: {
    createdSessionId: string | null;
    createdUserId: string | null;
  };
}

/**
 * Tell a new account from an existing one after Apple or Google sign-in.
 * Both go through the same button: Clerk signs in when the account exists
 * and creates it when it doesn't.
 *
 * @param outcome what Clerk's flow returned
 * @returns the new account's user id, or null when the flow signed in to an
 *   existing account or was canceled
 */
export function getNewAccountUserId(
  outcome: SocialSignInOutcome,
): string | null {
  const { createdSessionId, signUp } = outcome;
  if (!createdSessionId || !signUp) return null;
  // An existing account's session comes from the sign-in attempt instead.
  if (signUp.createdSessionId !== createdSessionId) return null;
  return signUp.createdUserId;
}

/**
 * Whether the contact can be saved now.
 *
 * @param state.planId the plan on screen; null while it loads
 * @param state.onboardingPlanId the plan onboarding created. The contact goes
 *   on that plan and no other.
 * @param state.isViewingSharedPlan someone else's plan is on screen; the
 *   contact belongs on the account's own plan
 * @param state.isPlanKeyReady the plan's encryption key is loaded. A new
 *   account gets its key a few seconds after its plan, and a save before
 *   then would be sent unencrypted.
 */
export function canSavePendingContact(state: {
  planId: string | null;
  onboardingPlanId: string | null;
  isViewingSharedPlan: boolean;
  isPlanKeyReady: boolean;
}): boolean {
  return (
    state.planId !== null &&
    state.planId === state.onboardingPlanId &&
    !state.isViewingSharedPlan &&
    state.isPlanKeyReady
  );
}

/** A contact and the account it is waiting for. */
export interface HeldPendingContact {
  userId: string;
  contact: PendingContact;
  /**
   * The plan onboarding created for this contact; null until it exists. Kept
   * with the contact, so a remount between the two saves doesn't lose it.
   */
  planId: string | null;
}

/** How many times one contact's save is tried before giving up. */
export const MAX_SAVE_ATTEMPTS = 3;

/** How long to wait after a failed save before checking again, in ms. */
export const SAVE_RETRY_DELAY_MS = 20_000;

/** Progress of the held contact's save. */
interface SaveProgress {
  /** Id for the entry, the same on every attempt (see claimPendingContactSave) */
  entryId: string;
  /** Attempts started so far */
  attempts: number;
  /** An attempt is running */
  isSaving: boolean;
}

let held: HeldPendingContact | null = null;
// Kept apart from `held`, so the snapshot React reads only changes when the
// contact itself does.
let saveProgress: SaveProgress | null = null;
const listeners = new Set<() => void>();

function setHeld(next: HeldPendingContact | null) {
  held = next;
  saveProgress = null;
  listeners.forEach((listener) => listener());
}

/**
 * Keep a contact for a new account. Replaces any contact held before.
 *
 * @param contact the contact typed in onboarding
 * @param userId the account that was just created
 */
export function holdPendingContact(contact: PendingContact, userId: string) {
  setHeld({ userId, contact, planId: null });
}

/**
 * Record the plan onboarding created, so the held contact is saved on it.
 * Does nothing when no contact is held for that account.
 *
 * @param userId the account the plan was created for
 * @param planId the plan that was created
 */
export function setPendingContactPlan(userId: string, planId: string) {
  if (!held || held.userId !== userId || held.planId === planId) return;
  // Not setHeld: that would forget a save that is already running.
  held = { ...held, planId };
  listeners.forEach((listener) => listener());
}

/**
 * The plan the signed-in account's held contact goes on.
 *
 * @returns null when that plan doesn't exist yet, or no contact is held for
 *   this account
 */
export function pendingContactPlanFor(
  heldContact: HeldPendingContact | null,
  userId: string | null | undefined,
): string | null {
  if (!heldContact || !userId || heldContact.userId !== userId) return null;
  return heldContact.planId;
}

/** Drop the held contact, whatever state its save is in (at sign-out). */
export function clearPendingContact() {
  setHeld(null);
}

/**
 * Claim the held contact for one save attempt. The claim lives here, not in
 * a component, so a remounted screen can't start a second save while one is
 * running.
 *
 * @param contact the contact about to be saved (see pendingContactFor)
 * @param newEntryId makes an id for the entry; called once per contact. Every
 *   attempt reuses that id, so the server refuses a repeat of a save whose
 *   response was lost, and no duplicate contact is created.
 * @returns the entry id to save with, or null when there is nothing to do:
 *   the contact is no longer held, a save is running, or MAX_SAVE_ATTEMPTS
 *   attempts have failed
 */
export function claimPendingContactSave(
  contact: PendingContact,
  newEntryId: () => string,
): string | null {
  if (!held || held.contact !== contact) return null;
  if (!saveProgress) {
    saveProgress = { entryId: newEntryId(), attempts: 0, isSaving: false };
  }
  if (saveProgress.isSaving || saveProgress.attempts >= MAX_SAVE_ATTEMPTS) {
    return null;
  }
  saveProgress.isSaving = true;
  saveProgress.attempts += 1;
  return saveProgress.entryId;
}

/**
 * Report how a claimed save attempt ended.
 *
 * - Saved: the contact is dropped.
 * - Failed: it stays held, and can be claimed again.
 * - Does nothing when that contact is no longer the one held (signed out, or
 *   another sign-up has handed over its own since).
 *
 * @param contact the contact that was claimed
 * @param wasSaved whether the save succeeded
 */
export function settlePendingContactSave(
  contact: PendingContact,
  wasSaved: boolean,
) {
  if (!held || held.contact !== contact) return;
  if (wasSaved) {
    setHeld(null);
  } else if (saveProgress) {
    saveProgress.isSaving = false;
  }
}

/** What is held right now, whoever it is for (for useSyncExternalStore). */
export function getHeldPendingContact(): HeldPendingContact | null {
  return held;
}

/**
 * The contact waiting for the signed-in account.
 *
 * @param heldContact what is held (see getHeldPendingContact)
 * @param userId the signed-in account; null or undefined when signed out
 * @returns null when nothing is held, or when it is held for another account
 */
export function pendingContactFor(
  heldContact: HeldPendingContact | null,
  userId: string | null | undefined,
): PendingContact | null {
  if (!heldContact || !userId || heldContact.userId !== userId) return null;
  return heldContact.contact;
}

/**
 * Be told when the held contact changes (for useSyncExternalStore).
 *
 * @returns a function that stops the notifications
 */
export function subscribeToPendingContact(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
