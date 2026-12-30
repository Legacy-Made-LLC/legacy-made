/**
 * The answer to onboarding's "What brought you here?": the plan it asks for
 * once the user has signed in, and how the answer is kept on the device
 * until then.
 *
 * Whose answer it is:
 * - It is given while signed out, so it starts with no user id on it.
 * - The first signed-in user it meets claims it: their id is written on it
 *   as soon as their session starts (see syncStoredPlanIntentWithUser), and
 *   again where it is used (useFirstPlanSetup), in case it was stored after
 *   that.
 * - From then on only that user may use it (isPlanIntentUsableBy). For any
 *   other signed-in user it is removed.
 */

import type { NewPlanDetails } from "@/api/types";
import type { PlanIntent } from "@/data/OnboardingContext";
import {
  isPlanRelationship,
  PLAN_FIELD_MAX_LENGTHS,
  validateDisplayName,
} from "@/lib/planSubject";
import type { SignedInUserChange } from "@/lib/signedInUser";

/**
 * Device storage key for the answer. The key is shared by everyone on the
 * device (no user exists when the answer is given); the user id is kept
 * inside the stored value once a user has claimed it.
 */
export const PENDING_PLAN_INTENT_KEY = "legacy_made_pending_plan_intent";

/**
 * How long a stored answer is used, in milliseconds (one hour).
 *
 * Long enough to cover a restart between creating the account and creating
 * the plan. Short, because an answer nobody has claimed yet isn't tied to
 * an account: an old one must not turn into a plan for whoever signs up on
 * this device later.
 */
export const PLAN_INTENT_MAX_AGE_MS = 60 * 60 * 1000;

/** A stored answer, and who it belongs to. */
export interface StoredPlanIntent {
  /** The answer */
  intent: PlanIntent;
  /**
   * When the answer was given, in milliseconds since the epoch. Claiming
   * the answer doesn't change it, so a claim never extends the hour.
   */
  savedAt: number;
  /** Id of the signed-in user who claimed the answer; null until one has */
  userId: string | null;
}

/**
 * The plan to create for an onboarding answer.
 * @returns null when the answer doesn't ask for a plan (no answer, or a
 *   person who came to accept an invitation)
 */
export function planDetailsForIntent(
  intent: PlanIntent | null,
): NewPlanDetails | null {
  if (!intent) return null;
  switch (intent.planningFor) {
    case "self":
      return { planType: "self" };
    case "other":
      return {
        planType: "dependent",
        forName: intent.forName.trim(),
        forRelationship: intent.forRelationship,
      };
    case "invited":
      return null;
  }
}

/**
 * The answer as text for device storage.
 * @param intent the answer to keep
 * @param savedAt when the answer was given, in milliseconds since the epoch
 * @param userId the signed-in user who claimed the answer; leave out (or
 *   null) for an answer nobody has claimed
 */
export function serializePlanIntent(
  intent: PlanIntent,
  savedAt: number,
  userId: string | null = null,
): string {
  // No user id field at all while unclaimed: the same text as before
  // answers carried one.
  return JSON.stringify(
    userId === null ? { intent, savedAt } : { intent, savedAt, userId },
  );
}

/**
 * Read a stored answer back, without who it belongs to.
 * @param raw the stored text, if any
 * @param now the current time, in milliseconds since the epoch
 * @returns null when nothing is stored, the text isn't a valid answer, or it
 *   is older than PLAN_INTENT_MAX_AGE_MS
 */
export function parseStoredPlanIntent(
  raw: string | undefined,
  now: number,
): PlanIntent | null {
  return readStoredPlanIntent(raw, now)?.intent ?? null;
}

/**
 * Read a stored answer back, with who it belongs to.
 * @param raw the stored text, if any
 * @param now the current time, in milliseconds since the epoch
 * @returns null when nothing is stored, the text isn't a valid answer, or it
 *   is older than PLAN_INTENT_MAX_AGE_MS. An answer stored without a user
 *   id (before answers carried one, or not claimed yet) reads as unclaimed.
 */
export function readStoredPlanIntent(
  raw: string | undefined,
  now: number,
): StoredPlanIntent | null {
  if (!raw) return null;

  let stored: unknown;
  try {
    stored = JSON.parse(raw);
  } catch {
    // Not JSON: treat as nothing stored.
    return null;
  }
  if (!isRecord(stored) || !isRecord(stored.intent)) return null;

  // Step 1: too old, or dated in the future (the clock was changed).
  const { savedAt, intent } = stored;
  if (typeof savedAt !== "number") return null;
  const age = now - savedAt;
  if (age < 0 || age > PLAN_INTENT_MAX_AGE_MS) return null;

  // Step 2: who claimed it. No field means nobody has; anything that isn't
  // a user id makes the whole answer unusable, so a damaged claim can't
  // read as "anyone may use this".
  let userId: string | null = null;
  if (stored.userId !== undefined && stored.userId !== null) {
    if (typeof stored.userId !== "string" || !stored.userId) return null;
    userId = stored.userId;
  }

  // Step 3: rebuild the answer from the fields each path has, so nothing
  // unexpected in storage reaches the create request.
  const rebuilt = rebuildPlanIntent(intent);
  return rebuilt && { intent: rebuilt, savedAt, userId };
}

/**
 * Rebuild an answer from the fields its path has.
 * @param intent the `intent` object as read from storage
 * @returns null when it isn't an answer the app would accept
 */
function rebuildPlanIntent(intent: Record<string, unknown>): PlanIntent | null {
  switch (intent.planningFor) {
    case "self":
      return { planningFor: "self" };
    case "invited":
      return { planningFor: "invited" };
    case "other": {
      const { forName, forRelationship } = intent;
      if (typeof forName !== "string" || !forName.trim()) return null;
      if (
        validateDisplayName(forName, PLAN_FIELD_MAX_LENGTHS.firstName) !==
        undefined
      ) {
        return null;
      }
      if (
        typeof forRelationship !== "string" ||
        !isPlanRelationship(forRelationship)
      ) {
        return null;
      }
      return { planningFor: "other", forName, forRelationship };
    }
    default:
      return null;
  }
}

/**
 * Whether the signed-in user may use an answer.
 * - Nobody signed in: no.
 * - Unclaimed: yes. The first signed-in user to get this far claims it.
 * - Claimed: only the user who claimed it.
 * @param claimedBy the user id on the answer, or null when unclaimed
 * @param userId the signed-in user's id, or null/undefined when nobody is
 */
export function isPlanIntentUsableBy(
  claimedBy: string | null,
  userId: string | null | undefined,
): boolean {
  if (!userId) return false;
  return claimedBy === null || claimedBy === userId;
}

/**
 * The plan answer a new account starts with, when sign-up has just finished.
 *
 * @param pending the answer waiting right now
 * @param setAside the answer put aside when "Sign in" was tapped in
 *   onboarding. Someone who then signs up after all still wants that plan.
 * @returns null when no plan was asked for
 */
export function planIntentAtSignUp(
  pending: PlanIntent | null,
  setAside: PlanIntent | null,
): PlanIntent | null {
  return pending ?? setAside;
}

/**
 * Whether the contact typed in onboarding goes with a new account. It belongs
 * on the plan onboarding asks for, so without one there is nowhere for it.
 */
export function takesContactAlong(intent: PlanIntent | null): boolean {
  return intent !== null && intent.planningFor !== "invited";
}

/** The one call dropping the stored answer needs; device storage has it. */
interface PlanIntentStorage {
  remove: (key: string) => unknown;
}

/** The calls reading and claiming the stored answer need. */
interface ClaimablePlanIntentStorage extends PlanIntentStorage {
  getString: (key: string) => string | undefined;
  set: (key: string, value: string) => void;
}

/**
 * What became of the stored answer when a signed-in user met it.
 * - "none": nothing usable is stored.
 * - "claimed": it had no user id; this user's is on it now.
 * - "kept": it was this user's already.
 * - "removed": it was another user's, and is gone.
 */
export type PlanIntentClaimOutcome = "none" | "claimed" | "kept" | "removed";

/**
 * Tie the stored answer to a signed-in user, or remove it when it is
 * someone else's.
 * @param storage device storage holding the answer
 * @param userId the signed-in user's id
 * @param now the current time, in milliseconds since the epoch
 */
export function claimStoredPlanIntent(
  storage: ClaimablePlanIntentStorage,
  userId: string,
  now: number,
): PlanIntentClaimOutcome {
  const stored = readStoredPlanIntent(
    storage.getString(PENDING_PLAN_INTENT_KEY),
    now,
  );
  if (!stored) return "none";
  if (stored.userId === userId) return "kept";
  if (stored.userId !== null) {
    storage.remove(PENDING_PLAN_INTENT_KEY);
    return "removed";
  }
  // The time it was given stays, so claiming doesn't extend its hour.
  storage.set(
    PENDING_PLAN_INTENT_KEY,
    serializePlanIntent(stored.intent, stored.savedAt, userId),
  );
  return "claimed";
}

/**
 * Remove the stored answer if one user has claimed it. An answer nobody
 * has claimed is left alone: it may be the next person's, given after this
 * user's session ended.
 * @param storage device storage holding the answer
 * @param userId the user whose answer goes
 * @param now the current time, in milliseconds since the epoch
 * @returns true when the stored answer was removed
 */
export function dropStoredPlanIntentClaimedBy(
  storage: ClaimablePlanIntentStorage,
  userId: string,
  now: number,
): boolean {
  const stored = readStoredPlanIntent(
    storage.getString(PENDING_PLAN_INTENT_KEY),
    now,
  );
  if (stored?.userId !== userId) return false;
  storage.remove(PENDING_PLAN_INTENT_KEY);
  return true;
}

/**
 * Drop the stored answer when the signed-in user has gone away or been
 * replaced, so it can't become a plan for whoever signs in next.
 *
 * Signing in (nobody, then a user) keeps it: the answer is given while
 * signed out, and the plan is created from it right after sign-up.
 * @param storage device storage holding the answer
 * @param change what happened to the signed-in user (see signedInUserChange)
 * @returns true when the stored answer was dropped
 */
export function dropStoredPlanIntentOnUserChange(
  storage: PlanIntentStorage,
  change: SignedInUserChange,
): boolean {
  if (change === "none") return false;
  storage.remove(PENDING_PLAN_INTENT_KEY);
  return true;
}

/**
 * What became of the stored answer on one reading of the signed-in user:
 * "dropped" when the user went away or was replaced, otherwise as
 * PlanIntentClaimOutcome.
 */
export type PlanIntentSyncOutcome = PlanIntentClaimOutcome | "dropped";

/**
 * Bring the stored answer in line with who is signed in. Call on every
 * reading of the signed-in user, from above anything that uses the answer.
 * 1. The signed-in user went away or was replaced: the answer is dropped
 *    (dropStoredPlanIntentOnUserChange).
 * 2. Nobody is signed in: it is left alone. Someone may be answering now,
 *    or about to sign back in.
 * 3. Someone is signed in: an unclaimed answer becomes theirs, their own is
 *    kept, and another user's is removed (claimStoredPlanIntent). This is
 *    what ties the answer to an account from the moment its session starts,
 *    whether or not its plan then gets created.
 * @param storage device storage holding the answer
 * @param change what happened to the signed-in user (see signedInUserChange)
 * @param currentUserId the signed-in user's id, or null when nobody is
 * @param now the current time, in milliseconds since the epoch
 */
export function syncStoredPlanIntentWithUser(
  storage: ClaimablePlanIntentStorage,
  change: SignedInUserChange,
  currentUserId: string | null,
  now: number,
): PlanIntentSyncOutcome {
  if (dropStoredPlanIntentOnUserChange(storage, change)) return "dropped";
  if (currentUserId === null) return "none";
  return claimStoredPlanIntent(storage, currentUserId, now);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
