import { ApiClientError } from "@/api/errors";
import type { DeletedPlan, Plan } from "@/api/types";

import {
  canStillBeRestored,
  isOwnPlanInTheWay,
  describeDeleteConfirmation,
  describeDeleted,
  describeDeleteError,
  describeRestoreAction,
  describeRestored,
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

const deletedOwn = makeDeletedPlan({ ...own });
const deletedMoms = makeDeletedPlan({ ...moms });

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

  it("says nobody can open it, who is told, and how long the plan keeps", () => {
    const { message, confirmLabel } = describeDeleteConfirmation(moms);

    expect(message).toContain("no one can open it, including you");
    expect(message).toContain("we’ll let them know by email");
    expect(message).toContain("restore it from Plans for the next 30 days");
    expect(message).toContain("permanently deleted");
    expect(confirmLabel).toBe("Delete plan");
  });

  it("warns, for the person's own plan only, that a new one blocks a restore", () => {
    const warning =
      "If you start a new plan of your own before then, this one can’t be restored while you have the new one.";

    expect(describeDeleteConfirmation(own).message).toContain(warning);
    expect(describeDeleteConfirmation(moms).message).not.toContain(warning);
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
        deletedMoms,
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
        deletedMoms,
      ).kind,
    ).toBe("message");
  });

  it("explains that a new plan of the person's own is in the way, for as long as they have it", () => {
    expect(describeRestoreError(refusal(409), deletedOwn)).toEqual({
      kind: "message",
      message:
        "You’ve started a new plan of your own since this one was deleted. An account keeps one plan of its own, so this one can’t be restored while you have the new one.",
    });
  });

  it("names the plan that is gone for good, since it has left the list", () => {
    expect(describeRestoreError(refusal(404), deletedMoms)).toEqual({
      kind: "message",
      message: "Mom’s plan can no longer be restored.",
    });
    expect(describeRestoreError(refusal(404), deletedOwn)).toEqual({
      kind: "message",
      message: "Your plan can no longer be restored.",
    });
  });

  it("asks for a pause when deletes and restores came too fast", () => {
    const failure = describeRestoreError(refusal(429), deletedMoms);

    expect(failure.kind).toBe("message");
    expect(failure.kind === "message" && failure.message).toContain(
      "Please wait a little",
    );
  });

  it("asks to try again for anything else", () => {
    expect(describeRestoreError(new Error("boom"), deletedMoms)).toEqual({
      kind: "message",
      message:
        "We couldn’t restore this plan just now. Please try again in a moment.",
    });
  });
});

describe("isOwnPlanInTheWay", () => {
  const deletedOwnPlan = makeDeletedPlan({ id: "old-own", planType: "self" });
  const newOwnPlan = makePlan({ id: "new-own", planType: "self" });

  it("is true for the person's own deleted plan while they have a newer one", () => {
    expect(isOwnPlanInTheWay(deletedOwnPlan, newOwnPlan)).toBe(true);
  });

  it("is false when they have no plan of their own", () => {
    expect(isOwnPlanInTheWay(deletedOwnPlan, null)).toBe(false);
  });

  it("is false for a plan they manage for someone else", () => {
    const deletedManagedPlan = makeDeletedPlan({
      id: "moms",
      planType: "dependent",
    });

    expect(isOwnPlanInTheWay(deletedManagedPlan, newOwnPlan)).toBe(false);
  });

  it("is false while this device still lists the deleted plan as their own", () => {
    const sameAsLive = makePlan({ id: "old-own", planType: "self" });

    expect(isOwnPlanInTheWay(deletedOwnPlan, sameAsLive)).toBe(false);
  });
});

describe("describeRestored", () => {
  it("says which plan is back", () => {
    expect(describeRestored(moms)).toBe("Mom’s plan has been restored.");
    expect(describeRestored(own)).toBe("Your plan has been restored.");
  });
});

describe("describeRestoreDeadline", () => {
  // Removed for good at 3:00 PM UTC on January 9.
  const plan = makeDeletedPlan({ purgeAt: "2027-01-09T15:00:00.000Z" });
  const weeksBefore = new Date("2026-12-10T15:00:00.000Z");

  it("names the last whole day, not the day the plan is removed", () => {
    expect(describeRestoreDeadline(plan, weeksBefore, "UTC")).toBe(
      "Can be restored through January 8",
    );
  });

  it("writes the day in the zone asked for", () => {
    // 3:00 AM UTC on the 9th is still the evening of the 8th in Chicago.
    const early = makeDeletedPlan({ purgeAt: "2027-01-09T03:00:00.000Z" });

    expect(describeRestoreDeadline(early, weeksBefore, "UTC")).toBe(
      "Can be restored through January 8",
    );
    expect(describeRestoreDeadline(early, weeksBefore, "America/Chicago")).toBe(
      "Can be restored through January 7",
    );
  });

  it("doesn't count the day a plan is removed at midnight", () => {
    const atMidnight = makeDeletedPlan({ purgeAt: "2027-01-09T00:00:00.000Z" });

    expect(describeRestoreDeadline(atMidnight, weeksBefore, "UTC")).toBe(
      "Can be restored through January 8",
    );
  });

  it("still names the day before when that day is today", () => {
    const dayBefore = new Date("2027-01-08T20:00:00.000Z");

    expect(describeRestoreDeadline(plan, dayBefore, "UTC")).toBe(
      "Can be restored through January 8",
    );
  });

  it("gives the time on the last day", () => {
    const lastMorning = new Date("2027-01-09T08:00:00.000Z");

    expect(describeRestoreDeadline(plan, lastMorning, "UTC")).toBe(
      "Can be restored until 3:00 PM today",
    );
    expect(describeRestoreDeadline(plan, lastMorning, "America/Chicago")).toBe(
      "Can be restored until 9:00 AM today",
    );
  });

  it("says so once the time has passed", () => {
    const atTheEnd = new Date(plan.purgeAt);
    const after = new Date("2027-01-09T15:00:01.000Z");

    expect(describeRestoreDeadline(plan, atTheEnd, "UTC")).toBe(
      "Can no longer be restored",
    );
    expect(describeRestoreDeadline(plan, after, "UTC")).toBe(
      "Can no longer be restored",
    );
  });

  it("names the right day across a clock change", () => {
    // Clocks go back on November 1, 2026 in Chicago: a 25-hour day.
    const lateOnTheLongDay = makeDeletedPlan({
      purgeAt: "2026-11-02T05:30:00.000Z", // 11:30 PM on November 1 there
    });
    // Clocks go forward on March 14, 2027: a 23-hour day.
    const afterTheShortDay = makeDeletedPlan({
      purgeAt: "2027-03-15T05:30:00.000Z", // 12:30 AM on March 15 there
    });
    const before = new Date("2026-10-20T12:00:00.000Z");

    expect(
      describeRestoreDeadline(lateOnTheLongDay, before, "America/Chicago"),
    ).toBe("Can be restored through October 31");
    expect(
      describeRestoreDeadline(afterTheShortDay, before, "America/Chicago"),
    ).toBe("Can be restored through March 14");
  });

  it("gives the time on a last day that is 25 hours long", () => {
    // 12:30 AM on November 1 in Chicago, before the clocks go back. The
    // plan is removed at 11:45 PM the same day, 24 hours 15 minutes later.
    const startOfTheLongDay = new Date("2026-11-01T05:30:00.000Z");
    const endOfTheLongDay = makeDeletedPlan({
      purgeAt: "2026-11-02T05:45:00.000Z",
    });

    expect(
      describeRestoreDeadline(
        endOfTheLongDay,
        startOfTheLongDay,
        "America/Chicago",
      ),
    ).toBe("Can be restored until 11:45 PM today");
  });
});

describe("canStillBeRestored", () => {
  const plan = makeDeletedPlan({ purgeAt: "2027-01-09T15:00:00.000Z" });

  it("is true until the moment the plan is removed, and false from then on", () => {
    expect(canStillBeRestored(plan, new Date("2027-01-09T14:59:59.000Z"))).toBe(
      true,
    );
    expect(canStillBeRestored(plan, new Date(plan.purgeAt))).toBe(false);
    expect(canStillBeRestored(plan, new Date("2027-01-10T00:00:00.000Z"))).toBe(
      false,
    );
  });
});

describe("describeDeleted", () => {
  const now = new Date("2026-12-10T15:00:00.000Z");

  it("says which plan was deleted and how long the way back stays", () => {
    expect(
      describeDeleted(
        makeDeletedPlan({ ...moms, purgeAt: "2027-01-09T15:00:00.000Z" }),
        now,
        "UTC",
      ),
    ).toBe(
      "Mom’s plan was deleted. You can restore it below through January 8.",
    );
    expect(
      describeDeleted(
        makeDeletedPlan({ purgeAt: "2027-01-09T15:00:00.000Z" }),
        now,
        "UTC",
      ),
    ).toBe(
      "Your plan was deleted. You can restore it below through January 8.",
    );
  });
});

describe("describeRestoreAction", () => {
  it("names the plan, so several Restore buttons can be told apart", () => {
    expect(describeRestoreAction(makeDeletedPlan({}))).toBe(
      "Restore your plan",
    );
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
