/**
 * The answer to onboarding's "What brought you here?": the plan it asks for
 * once the user has signed in, and how the answer is kept on the device
 * until then.
 */

import type { NewPlanDetails } from "@/api/types";
import type { PlanIntent } from "@/data/OnboardingContext";
import {
  isPlanRelationship,
  PLAN_FIELD_MAX_LENGTHS,
  validateDisplayName,
} from "@/lib/planSubject";
import type { SignedInUserChange } from "@/lib/signedInUser";

/** Device storage key for the answer (not tied to a user: none exists yet). */
export const PENDING_PLAN_INTENT_KEY = "legacy_made_pending_plan_intent";

/**
 * How long a stored answer is used, in milliseconds (one hour).
 *
 * Long enough to cover a restart between creating the account and creating
 * the plan. Short, because the answer isn't tied to an account: an old one
 * must not turn into a plan for whoever signs up on this device later.
 */
export const PLAN_INTENT_MAX_AGE_MS = 60 * 60 * 1000;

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
 * @param now the current time, in milliseconds since the epoch
 */
export function serializePlanIntent(intent: PlanIntent, now: number): string {
  return JSON.stringify({ intent, savedAt: now });
}

/**
 * Read a stored answer back.
 * @param raw the stored text, if any
 * @param now the current time, in milliseconds since the epoch
 * @returns null when nothing is stored, the text isn't a valid answer, or it
 *   is older than PLAN_INTENT_MAX_AGE_MS
 */
export function parseStoredPlanIntent(
  raw: string | undefined,
  now: number,
): PlanIntent | null {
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

  // Step 2: rebuild the answer from the fields each path has, so nothing
  // unexpected in storage reaches the create request.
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

/** The one call dropping the stored answer needs; device storage has it. */
interface PlanIntentStorage {
  remove: (key: string) => unknown;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
