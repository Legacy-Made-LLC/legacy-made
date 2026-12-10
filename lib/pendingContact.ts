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

/** What the onboarding contact form collects, as typed. */
export interface ContactFormAnswers {
  contactFirstName: string;
  contactLastName: string;
  contactRelationship: string;
  contactPhone: string;
  contactEmail: string;
}

/**
 * The contact to save after sign-up, from the onboarding answers.
 *
 * @param answers the contact form fields, as typed
 * @returns null when the step was skipped: a contact needs both a first and
 *   a last name
 */
export function buildPendingContact(
  answers: ContactFormAnswers,
): PendingContact | null {
  const firstName = answers.contactFirstName.trim();
  const lastName = answers.contactLastName.trim();
  if (!firstName || !lastName) return null;

  return {
    firstName,
    lastName,
    relationship: answers.contactRelationship.trim(),
    phone: answers.contactPhone.trim() || undefined,
    email: answers.contactEmail.trim() || undefined,
  };
}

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
 * @param state.hasPlan the signed-in account's plan has loaded
 * @param state.isViewingSharedPlan someone else's plan is on screen; the
 *   contact belongs on the account's own plan
 * @param state.isPlanKeyReady the plan's encryption key is loaded. A new
 *   account gets its key a few seconds after its plan, and a save before
 *   then would be sent unencrypted.
 */
export function canSavePendingContact(state: {
  hasPlan: boolean;
  isViewingSharedPlan: boolean;
  isPlanKeyReady: boolean;
}): boolean {
  return state.hasPlan && !state.isViewingSharedPlan && state.isPlanKeyReady;
}

/** A contact and the account it is waiting for. */
export interface HeldPendingContact {
  userId: string;
  contact: PendingContact;
}

let held: HeldPendingContact | null = null;
const listeners = new Set<() => void>();

function setHeld(next: HeldPendingContact | null) {
  held = next;
  listeners.forEach((listener) => listener());
}

/**
 * Keep a contact for a new account. Replaces any contact held before.
 *
 * @param contact the contact typed in onboarding
 * @param userId the account that was just created
 */
export function holdPendingContact(contact: PendingContact, userId: string) {
  setHeld({ userId, contact });
}

/** Drop the held contact, once it is saved. */
export function clearPendingContact() {
  setHeld(null);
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
