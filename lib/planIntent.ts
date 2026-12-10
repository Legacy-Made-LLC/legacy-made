/**
 * Turns the answer to onboarding's "What brought you here?" into the plan to
 * create once the user has signed in.
 */

import type { NewPlanDetails } from "@/api/types";
import type { PlanIntent } from "@/data/OnboardingContext";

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
