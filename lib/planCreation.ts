/**
 * Working out whether a plan exists after POST /plans failed.
 *
 * Creating a plan is not repeatable: asking twice for a plan for someone the
 * user helps makes two plans. So a failed request is never sent again by
 * itself. Instead the owned plans are read once and checked for the plan the
 * request asked for.
 */

import { ApiClientError } from "@/api/errors";
import type { NewPlanDetails, Plan } from "@/api/types";
import { tidyDisplayName } from "@/lib/planSubject";

/** The server refuses a second plan of the user's own with this status. */
const CONFLICT_STATUS = 409;

/**
 * Statuses that don't say what the API did with the request.
 * - 0: the API client's status for a request that got no response at all.
 * - 408: the API client's status for a request it gave up waiting on.
 * - 502, 503, 504: an answer from something in front of the API (a proxy or
 *   load balancer) that lost or gave up on the API's own answer.
 *
 * 500 is not here: it is the API itself saying the request failed.
 */
const UNKNOWN_OUTCOME_STATUSES: readonly number[] = [0, 408, 502, 503, 504];

/**
 * Whether the plan may exist even though the request failed.
 * - No answer from the API (timeout, dropped connection, gateway error): it
 *   may have created the plan.
 * - "You already have your own plan": it exists.
 * @param error what the create request rejected with
 * @param input the plan that was asked for
 */
export function mayHaveCreatedPlan(
  error: unknown,
  input: NewPlanDetails,
): boolean {
  if (!(error instanceof ApiClientError)) return false;
  if (error.statusCode === CONFLICT_STATUS) return input.planType === "self";
  return UNKNOWN_OUTCOME_STATUSES.includes(error.statusCode);
}

interface FindCreatedPlanParams {
  /** What the create request rejected with */
  error: unknown;
  /** The plan that was asked for */
  input: NewPlanDetails;
  /**
   * Ids of the plans the user owned before the request; undefined when the
   * owned plans hadn't loaded.
   */
  planIdsBefore: readonly string[] | undefined;
  /** The plans the user owns now, read after the failure */
  ownedNow: readonly Plan[];
}

/**
 * The plan a failed create request left behind, if it did.
 * @returns the plan to carry on with, or null when the request made none
 *   (or it can't be told apart from a plan the user already had)
 */
export function findCreatedPlan({
  error,
  input,
  planIdsBefore,
  ownedNow,
}: FindCreatedPlanParams): Plan | null {
  if (!mayHaveCreatedPlan(error, input)) return null;

  // An account has one plan of its own, so there is nothing to tell apart.
  if (input.planType === "self") {
    return ownedNow.find((plan) => plan.planType === "self") ?? null;
  }

  // A plan for someone else: only one that appeared since the request, for
  // the same person. Without the earlier list there is no telling.
  // Both names are tidied the way the form and the API tidy them, so spacing
  // alone can't hide the plan.
  if (!planIdsBefore) return null;
  const requestedName = tidyDisplayName(input.forName);
  const appeared = ownedNow.filter(
    (plan) =>
      plan.planType === "dependent" &&
      !planIdsBefore.includes(plan.id) &&
      plan.forName !== null &&
      tidyDisplayName(plan.forName) === requestedName,
  );
  if (appeared.length === 0) return null;
  // Newest first, in case an earlier attempt also left one behind.
  return appeared.reduce((newest, plan) =>
    plan.createdAt > newest.createdAt ? plan : newest,
  );
}
