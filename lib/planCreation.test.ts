import { ApiClientError } from "@/api/errors";
import type { Plan } from "@/api/types";

import {
  failureToRemember,
  findCreatedPlan,
  firstPlanAfterFailure,
  mayHaveCreatedPlan,
} from "./planCreation";

function makePlan(overrides: Partial<Plan>): Plan {
  return {
    id: "plan-1",
    userId: "user-1",
    name: "My plan",
    nickname: null,
    planType: "self",
    forName: null,
    forLastName: null,
    forCalledName: null,
    forRelationship: null,
    forEmail: null,
    e2eeEnabled: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

const noResponse = new ApiClientError("Network request failed", 0);
const timedOut = new ApiClientError("Request timeout", 408);
const alreadyHasOwnPlan = new ApiClientError(
  "You already have your own plan",
  409,
);
const serverError = new ApiClientError("Internal server error", 500);
const badGateway = new ApiClientError("Bad gateway", 502);
const serviceUnavailable = new ApiClientError("Service unavailable", 503);
const gatewayTimeout = new ApiClientError("Gateway timeout", 504);
const badRequest = new ApiClientError("Check the names", 400);

const forLinda = {
  planType: "dependent",
  forName: "Linda",
  forRelationship: "mother",
} as const;

describe("mayHaveCreatedPlan", () => {
  it("is true when the request got no answer", () => {
    expect(mayHaveCreatedPlan(noResponse, forLinda)).toBe(true);
    expect(mayHaveCreatedPlan(timedOut, { planType: "self" })).toBe(true);
  });

  it("is true when something in front of the API answered for it", () => {
    expect(mayHaveCreatedPlan(badGateway, forLinda)).toBe(true);
    expect(mayHaveCreatedPlan(serviceUnavailable, forLinda)).toBe(true);
    expect(mayHaveCreatedPlan(gatewayTimeout, { planType: "self" })).toBe(true);
  });

  it("is true when the server says the user's own plan exists", () => {
    expect(mayHaveCreatedPlan(alreadyHasOwnPlan, { planType: "self" })).toBe(
      true,
    );
  });

  it("is false when the API answered with a refusal or its own error", () => {
    expect(mayHaveCreatedPlan(serverError, forLinda)).toBe(false);
    expect(mayHaveCreatedPlan(badRequest, forLinda)).toBe(false);
    expect(mayHaveCreatedPlan(alreadyHasOwnPlan, forLinda)).toBe(false);
    expect(mayHaveCreatedPlan(new Error("Not signed in"), forLinda)).toBe(
      false,
    );
  });
});

describe("findCreatedPlan", () => {
  const selfPlan = makePlan({ id: "self-1" });
  const lindaPlan = makePlan({
    id: "linda-1",
    planType: "dependent",
    forName: "Linda",
    forRelationship: "mother",
    createdAt: "2026-12-05T00:00:00.000Z",
  });

  it("returns the user's own plan after 'you already have one'", () => {
    expect(
      findCreatedPlan({
        error: alreadyHasOwnPlan,
        input: { planType: "self" },
        planIdsBefore: [],
        ownedNow: [selfPlan],
      }),
    ).toBe(selfPlan);
  });

  it("returns the user's own plan after a request with no answer, even when the earlier list never loaded", () => {
    expect(
      findCreatedPlan({
        error: timedOut,
        input: { planType: "self" },
        planIdsBefore: undefined,
        ownedNow: [lindaPlan, selfPlan],
      }),
    ).toBe(selfPlan);
  });

  it("returns a plan for the same person that appeared since the request", () => {
    expect(
      findCreatedPlan({
        error: noResponse,
        input: { ...forLinda, forName: " Linda " },
        planIdsBefore: ["self-1"],
        ownedNow: [selfPlan, lindaPlan],
      }),
    ).toBe(lindaPlan);
  });

  it("matches the name whatever the spacing inside it", () => {
    const maryAnnPlan = makePlan({
      id: "mary-ann-1",
      planType: "dependent",
      forName: "Mary Ann",
      forRelationship: "mother",
    });
    expect(
      findCreatedPlan({
        error: noResponse,
        input: { ...forLinda, forName: "  Mary   Ann " },
        planIdsBefore: ["self-1"],
        ownedNow: [selfPlan, maryAnnPlan],
      }),
    ).toBe(maryAnnPlan);
  });

  it("finds the first plan of an account that owned none before", () => {
    // What first-plan setup asks once a later refresh brings in the plans.
    expect(
      findCreatedPlan({
        error: gatewayTimeout,
        input: forLinda,
        planIdsBefore: [],
        ownedNow: [lindaPlan],
      }),
    ).toBe(lindaPlan);
    expect(
      findCreatedPlan({
        error: serverError,
        input: forLinda,
        planIdsBefore: [],
        ownedNow: [lindaPlan],
      }),
    ).toBeNull();
  });

  it("returns the plan after a gateway error", () => {
    expect(
      findCreatedPlan({
        error: gatewayTimeout,
        input: forLinda,
        planIdsBefore: ["self-1"],
        ownedNow: [selfPlan, lindaPlan],
      }),
    ).toBe(lindaPlan);
  });

  it("ignores a plan for the same person that was there before", () => {
    expect(
      findCreatedPlan({
        error: noResponse,
        input: forLinda,
        planIdsBefore: ["self-1", "linda-1"],
        ownedNow: [selfPlan, lindaPlan],
      }),
    ).toBeNull();
  });

  it("ignores a new plan for a different person", () => {
    expect(
      findCreatedPlan({
        error: noResponse,
        input: { ...forLinda, forName: "Sam" },
        planIdsBefore: ["self-1"],
        ownedNow: [selfPlan, lindaPlan],
      }),
    ).toBeNull();
  });

  it("can't tell without the earlier list", () => {
    expect(
      findCreatedPlan({
        error: noResponse,
        input: forLinda,
        planIdsBefore: undefined,
        ownedNow: [selfPlan, lindaPlan],
      }),
    ).toBeNull();
  });

  it("picks the newest when more than one matching plan appeared", () => {
    const newerLindaPlan = makePlan({
      ...lindaPlan,
      id: "linda-2",
      createdAt: "2026-12-06T00:00:00.000Z",
    });
    expect(
      findCreatedPlan({
        error: timedOut,
        input: forLinda,
        planIdsBefore: ["self-1"],
        ownedNow: [selfPlan, lindaPlan, newerLindaPlan],
      }),
    ).toBe(newerLindaPlan);
  });

  it("returns nothing when the API answered with an error", () => {
    expect(
      findCreatedPlan({
        error: serverError,
        input: forLinda,
        planIdsBefore: ["self-1"],
        ownedNow: [selfPlan, lindaPlan],
      }),
    ).toBeNull();
    expect(
      findCreatedPlan({
        error: badRequest,
        input: { planType: "self" },
        planIdsBefore: [],
        ownedNow: [selfPlan],
      }),
    ).toBeNull();
  });
});

describe("failureToRemember", () => {
  const lostAnswer = { error: gatewayTimeout, requested: forLinda };
  const refused = { error: badRequest, requested: forLinda };
  const laterLostAnswer = { error: noResponse, requested: forLinda };

  it("keeps the first failure when there was none before", () => {
    expect(failureToRemember(null, refused)).toBe(refused);
    expect(failureToRemember(null, lostAnswer)).toBe(lostAnswer);
  });

  it("keeps a failure with an unknown outcome over a later refusal", () => {
    // The first request may still have made the plan; the refusal of the
    // second says nothing about that.
    expect(failureToRemember(lostAnswer, refused)).toBe(lostAnswer);
  });

  it("takes the latest failure when the earlier one was a plain refusal", () => {
    expect(failureToRemember(refused, lostAnswer)).toBe(lostAnswer);
    const refusedAgain = { error: serverError, requested: forLinda };
    expect(failureToRemember(refused, refusedAgain)).toBe(refusedAgain);
  });

  it("takes the latest failure when both left the outcome unknown", () => {
    expect(failureToRemember(lostAnswer, laterLostAnswer)).toBe(
      laterLostAnswer,
    );
  });
});

describe("firstPlanAfterFailure", () => {
  const selfPlan = makePlan({ id: "self-1" });
  const lindaPlan = makePlan({
    id: "linda-1",
    planType: "dependent",
    forName: "Linda",
    forRelationship: "mother",
  });
  const samPlan = makePlan({
    id: "sam-1",
    planType: "dependent",
    forName: "Sam",
    forRelationship: "father",
  });

  it("is 'none' while the account still owns no plan", () => {
    // "Try again" may send the request: the plan isn't there.
    expect(
      firstPlanAfterFailure({ error: gatewayTimeout, requested: forLinda }, []),
    ).toEqual({ kind: "none" });
    expect(
      firstPlanAfterFailure({ error: badRequest, requested: forLinda }, []),
    ).toEqual({ kind: "none" });
  });

  it("finds the plan a request with no answer left behind", () => {
    // "Try again" carries on with it instead of asking for a second one.
    expect(
      firstPlanAfterFailure({ error: badGateway, requested: forLinda }, [
        lindaPlan,
      ]),
    ).toEqual({ kind: "created", plan: lindaPlan });
    expect(
      firstPlanAfterFailure(
        { error: timedOut, requested: { planType: "self" } },
        [selfPlan],
      ),
    ).toEqual({ kind: "created", plan: selfPlan });
  });

  it("is 'other' for a plan for someone else", () => {
    expect(
      firstPlanAfterFailure({ error: badGateway, requested: forLinda }, [
        samPlan,
      ]),
    ).toEqual({ kind: "other" });
  });

  it("is 'other' for a plan that appeared after the API refused the request", () => {
    // The API said it made nothing, so this plan came from somewhere else.
    expect(
      firstPlanAfterFailure({ error: badRequest, requested: forLinda }, [
        lindaPlan,
      ]),
    ).toEqual({ kind: "other" });
    expect(
      firstPlanAfterFailure({ error: serverError, requested: forLinda }, [
        lindaPlan,
      ]),
    ).toEqual({ kind: "other" });
  });
});
