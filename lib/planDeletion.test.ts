import { ApiClientError } from "@/api/errors";
import type { DeletedPlan, Plan } from "@/api/types";

import {
  describeDeleteConfirmation,
  describeDeleteError,
  describeRestoreAction,
  describeRestoreDeadline,
  describeRestoreError,
  findOriginalPlanId,
  withDeletedPlan,
  withoutPlan,
  withRestoredPlan,
} from "./planDeletion";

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

function makeDeletedPlan(overrides: Partial<DeletedPlan>): DeletedPlan {
  return {
    ...makePlan({}),
    deletedAt: "2026-12-10T18:00:00.000Z",
    purgeAt: "2027-01-09T18:00:00.000Z",
    ...overrides,
  };
}

const own = makePlan({ id: "own" });
const moms = makePlan({
  id: "mom",
  planType: "dependent",
  forName: "Linda",
  nickname: "Mom’s plan",
  createdAt: "2026-12-05T00:00:00.000Z",
});

/** A refusal with the body the API sends. */
const refusal = (statusCode: number, body: Record<string, unknown> = {}) =>
  new ApiClientError(
    typeof body.message === "string" ? body.message : "Refused",
    statusCode,
    { statusCode, message: "Refused", ...body },
  );

describe("findOriginalPlanId", () => {
  it("is the plan the API marks, even when another plan is older", () => {
    const older = makePlan({
      id: "older",
      createdAt: "2026-11-01T00:00:00.000Z",
      isOriginalPlan: false,
    });
    const original = makePlan({ id: "original", isOriginalPlan: true });

    expect(findOriginalPlanId([older, original])).toBe("original");
  });

  it("is none of the plans when the API marks none: the original is deleted or gone", () => {
    const first = makePlan({ id: "first", isOriginalPlan: false });
    const second = makePlan({
      id: "second",
      createdAt: "2026-12-05T00:00:00.000Z",
      isOriginalPlan: false,
    });

    expect(findOriginalPlanId([first, second])).toBeNull();
  });

  it("is the oldest plan when the API predates plan deletion and marks nothing", () => {
    expect(findOriginalPlanId([moms, own])).toBe("own");
  });

  it("is null for an account that owns no plan", () => {
    expect(findOriginalPlanId([])).toBeNull();
  });
});

describe("describeDeleteConfirmation", () => {
  it("names the plan the way the app speaks to its owner", () => {
    expect(describeDeleteConfirmation(own).title).toBe("Delete your plan?");
    expect(describeDeleteConfirmation(moms).title).toBe("Delete Mom’s plan?");
  });

  it("says who loses access, that they are told, and how long the plan keeps", () => {
    const { message, confirmLabel } = describeDeleteConfirmation(own);

    expect(message).toContain("lose access and be told by email");
    expect(message).toContain("restore it from the Plans tab for 30 days");
    expect(message).toContain("deleted for good");
    expect(confirmLabel).toBe("Delete Plan");
  });
});

describe("describeDeleteError", () => {
  it("shows the API's own sentence at the limit of deleted plans", () => {
    const sentence =
      "You have 10 recently deleted plans, the most an account can have at one time.";

    expect(
      describeDeleteError(
        refusal(409, {
          code: "deleted_plans_limit_reached",
          message: sentence,
        }),
      ),
    ).toBe(sentence);
  });

  it("doesn't show the API's sentence for any other conflict", () => {
    expect(
      describeDeleteError(refusal(409, { message: "Some internal reason" })),
    ).toBe(
      "We couldn’t delete this plan just now. Please try again in a moment.",
    );
  });

  it("says so when the plan is already deleted", () => {
    expect(describeDeleteError(refusal(404))).toBe(
      "This plan has already been deleted.",
    );
  });

  it("asks for a pause when deletes and restores came too fast", () => {
    expect(describeDeleteError(refusal(429))).toContain("Please wait a little");
  });

  it("asks to try again for anything else", () => {
    const tryAgain =
      "We couldn’t delete this plan just now. Please try again in a moment.";

    expect(describeDeleteError(new Error("boom"))).toBe(tryAgain);
    expect(
      describeDeleteError(new ApiClientError("Network request failed", 0)),
    ).toBe(tryAgain);
    expect(describeDeleteError(refusal(500))).toBe(tryAgain);
  });
});

describe("describeRestoreError", () => {
  it("is the plan limit when the account has no room for the plan", () => {
    expect(
      describeRestoreError(
        refusal(403, {
          code: "QUOTA_EXCEEDED",
          details: { feature: "family_profiles", limit: 0, current: 1 },
        }),
      ),
    ).toEqual({ kind: "plan-limit" });
  });

  it("isn't the plan limit for another quota", () => {
    expect(
      describeRestoreError(
        refusal(403, {
          code: "QUOTA_EXCEEDED",
          details: { feature: "wishes" },
        }),
      ).kind,
    ).toBe("message");
  });

  it("explains that a new plan of the person's own is in the way", () => {
    expect(describeRestoreError(refusal(409))).toEqual({
      kind: "message",
      message:
        "You’ve started a new plan of your own since this one was deleted, so it can’t be restored.",
    });
  });

  it("says the plan is gone once its 30 days have passed", () => {
    expect(describeRestoreError(refusal(404))).toEqual({
      kind: "message",
      message: "This plan can no longer be restored.",
    });
  });

  it("asks for a pause when deletes and restores came too fast", () => {
    const failure = describeRestoreError(refusal(429));

    expect(failure.kind).toBe("message");
    expect(failure.kind === "message" && failure.message).toContain(
      "Please wait a little",
    );
  });

  it("asks to try again for anything else", () => {
    expect(describeRestoreError(new Error("boom"))).toEqual({
      kind: "message",
      message:
        "We couldn’t restore this plan just now. Please try again in a moment.",
    });
  });
});

describe("describeRestoreDeadline", () => {
  it("gives the day the plan is removed for good, in the zone asked for", () => {
    const plan = makeDeletedPlan({ purgeAt: "2027-01-09T03:00:00.000Z" });

    expect(describeRestoreDeadline(plan, "UTC")).toBe(
      "Can be restored until January 9",
    );
    // Still the evening of the 8th there.
    expect(describeRestoreDeadline(plan, "America/Chicago")).toBe(
      "Can be restored until January 8",
    );
  });
});

describe("describeRestoreAction", () => {
  it("names the plan, so several Restore buttons can be told apart", () => {
    expect(describeRestoreAction(makeDeletedPlan({}))).toBe("Restore My plan");
    expect(describeRestoreAction(makeDeletedPlan({ ...moms }))).toBe(
      "Restore Mom’s plan",
    );
  });
});

describe("the cached plan lists", () => {
  it("drops a deleted plan from the owned plans", () => {
    expect(withoutPlan([own, moms], "mom")).toEqual([own]);
  });

  it("leaves a list that never loaded as it is", () => {
    expect(withoutPlan(undefined, "mom")).toBeUndefined();
    expect(withDeletedPlan(undefined, makeDeletedPlan({}))).toBeUndefined();
    expect(withRestoredPlan(undefined, own)).toBeUndefined();
  });

  it("puts a newly deleted plan first, once", () => {
    const earlier = makeDeletedPlan({ id: "earlier" });
    const justDeleted = makeDeletedPlan({ id: "mom" });

    expect(withDeletedPlan([earlier], justDeleted)).toEqual([
      justDeleted,
      earlier,
    ]);
    // The same plan again (the list was refreshed in between).
    expect(withDeletedPlan([justDeleted, earlier], justDeleted)).toEqual([
      justDeleted,
      earlier,
    ]);
  });

  it("puts a restored plan back among the owned plans, once", () => {
    expect(withRestoredPlan([own], moms)).toEqual([own, moms]);
    expect(withRestoredPlan([own, moms], moms)).toEqual([own, moms]);
  });
});
