import {
  coversLimitNote,
  isDroppedWhenLimitChanges,
  paidLimitCopy,
  PLAN_LIMIT_NOTE_TIER_UNKNOWN,
  planLimitNote,
  planLimitNoteFor,
  planLimitRefusalFrom,
  planLimitRefusalNote,
  planLimitResponse,
  plansOnSaleReachedNote,
  type PlanLimitAccount,
} from "./paidLimit";

describe("paidLimitCopy", () => {
  it("names the trusted-contact limit and never mentions upgrading", () => {
    const copy = paidLimitCopy("trusted_limit_reached", {
      trustedContactsLimit: 3,
    });
    expect(copy.message).toContain("Each plan includes 3 trusted contacts.");
    expect(`${copy.title} ${copy.message}`).not.toMatch(/upgrade|subscribe/i);
  });

  it("never calls the open plan the user's own", () => {
    // The limit is per plan, and the open plan may be someone else's.
    for (const trustedContactsLimit of [3, undefined]) {
      const copy = paidLimitCopy("trusted_limit_reached", {
        trustedContactsLimit,
      });
      expect(`${copy.title} ${copy.message}`).not.toMatch(/your plan/i);
    }
  });

  it("uses the singular for a one-contact limit", () => {
    expect(
      paidLimitCopy("trusted_limit_reached", { trustedContactsLimit: 1 })
        .message,
    ).toContain("1 trusted contact.");
  });

  it("falls back to wording without a number when the limit is unknown", () => {
    expect(paidLimitCopy("trusted_limit_reached").message).toContain(
      "spots are all in use",
    );
    expect(
      paidLimitCopy("trusted_limit_reached", { trustedContactsLimit: -1 })
        .message,
    ).not.toMatch(/-1/);
  });

  it("formats the storage limit", () => {
    expect(
      paidLimitCopy("storage_limit", { storageLimitMB: 10240 }).message,
    ).toBe(
      "Your subscription includes 10 GB of secure storage. Delete files you no longer need to make room.",
    );
  });

  it("names the number of plans and never mentions upgrading", () => {
    const copy = paidLimitCopy("plan_limit_reached", { plansIncluded: 3 });
    expect(copy.title).toBe("All Your Plans Are in Use");
    expect(copy.message).toContain("includes 3 plans");
    expect(`${copy.title} ${copy.message}`).not.toMatch(/upgrade|subscribe/i);
  });

  it("has a generic fallback for other placements", () => {
    const title = "You\u2019ve Reached Your Subscription\u2019s Limit";
    expect(paidLimitCopy("wishes_limit_reached").title).toBe(title);
    expect(paidLimitCopy(undefined).title).toBe(title);
    expect(paidLimitCopy(undefined).message).not.toMatch(/your plan/i);
  });
});

describe("planLimitNote", () => {
  it("names the number of plans the subscription includes", () => {
    expect(planLimitNote(5)).toBe(
      "Your subscription includes 5 plans, and you\u2019ve reached that number.",
    );
  });

  it("uses the singular for one plan", () => {
    expect(planLimitNote(1)).toContain("includes 1 plan,");
  });

  it("falls back to wording without a number when the limit is unknown", () => {
    const unknown =
      "You\u2019ve reached the number of plans your subscription includes.";
    expect(planLimitNote()).toBe(unknown);
    expect(planLimitNote(null)).toBe(unknown);
    expect(planLimitNote(0)).toBe(unknown);
    expect(planLimitNote(null, 5)).toBe(unknown);
  });

  it("gives both numbers when the account owns more than the subscription includes", () => {
    expect(planLimitNote(3, 5)).toBe(
      "Your subscription includes 3 plans, and you already have 5.",
    );
    expect(planLimitNote(1, 2)).toBe(
      "Your subscription includes 1 plan, and you already have 2.",
    );
  });

  it("says the number is reached when the count matches or is unknown", () => {
    const reached =
      "Your subscription includes 3 plans, and you\u2019ve reached that number.";
    expect(planLimitNote(3, 3)).toBe(reached);
    expect(planLimitNote(3, null)).toBe(reached);
    expect(planLimitNote(3)).toBe(reached);
  });
});

/** A Free account with one plan, where Individual includes three. */
const account = (
  overrides: Partial<PlanLimitAccount> = {},
): PlanLimitAccount => ({
  isKnown: true,
  isFree: true,
  ownedPlanCount: 1,
  plansIncluded: 1,
  plansOnSale: 3,
  ...overrides,
});

describe("planLimitResponse", () => {
  it("opens the paywall for a Free account", () => {
    expect(planLimitResponse(account())).toBe("paywall");
    expect(planLimitResponse(account({ ownedPlanCount: 2 }))).toBe("paywall");
  });

  it("shows a subscriber a note", () => {
    expect(
      planLimitResponse(
        account({ isFree: false, ownedPlanCount: 3, plansIncluded: 3 }),
      ),
    ).toBe("note");
  });

  it("shows a note while the subscription is unknown, whatever the defaults say", () => {
    expect(planLimitResponse(account({ isKnown: false }))).toBe("note");
    expect(planLimitResponse(account({ isKnown: false, isFree: false }))).toBe(
      "note",
    );
  });

  it("shows a note to a Free account that owns every plan the subscription on sale includes", () => {
    // Plans kept after a subscription ended: buying again makes no room.
    expect(planLimitResponse(account({ ownedPlanCount: 3 }))).toBe("note");
    expect(planLimitResponse(account({ ownedPlanCount: 5 }))).toBe("note");
    expect(
      planLimitResponse(account({ ownedPlanCount: 5, plansOnSale: 5 })),
    ).toBe("note");
  });

  it("follows the subscription on sale, not a fixed number", () => {
    expect(
      planLimitResponse(account({ ownedPlanCount: 3, plansOnSale: 5 })),
    ).toBe("paywall");
    // Unlimited or unknown: upgrading always makes room.
    expect(
      planLimitResponse(account({ ownedPlanCount: 9, plansOnSale: null })),
    ).toBe("paywall");
  });

  it("counts the plans a refusal reports when the app's list is behind", () => {
    const refusal = { plansIncluded: 1, ownedPlanCount: 3 };
    expect(planLimitResponse(account(), refusal)).toBe("note");
    expect(
      planLimitResponse(account(), { plansIncluded: 1, ownedPlanCount: null }),
    ).toBe("paywall");
  });

  it("has a note for an unknown subscription that doesn't mention one", () => {
    expect(PLAN_LIMIT_NOTE_TIER_UNKNOWN).not.toMatch(/subscri|upgrade/i);
  });
});

describe("planLimitRefusalFrom", () => {
  it("counts the first plan on top of the server's numbers", () => {
    expect(planLimitRefusalFrom({ limit: 2, current: 2 })).toEqual({
      plansIncluded: 3,
      ownedPlanCount: 3,
    });
    expect(planLimitRefusalFrom({ limit: 0, current: 0 })).toEqual({
      plansIncluded: 1,
      ownedPlanCount: 1,
    });
  });

  it("leaves out a number the server didn't send or that isn't a count", () => {
    const none = { plansIncluded: null, ownedPlanCount: null };
    expect(planLimitRefusalFrom(undefined)).toEqual(none);
    expect(planLimitRefusalFrom({})).toEqual(none);
    expect(planLimitRefusalFrom({ limit: -1, current: 1.5 })).toEqual(none);
  });
});

describe("plansOnSaleReachedNote", () => {
  it("says there\u2019s no room for another plan, and why subscribing wouldn\u2019t help", () => {
    expect(plansOnSaleReachedNote(3, 3)).toBe(
      "There isn\u2019t room to add another plan. You have 3 plans, and the subscription available today includes up to 3.",
    );
  });

  it("gives both numbers when the account has more", () => {
    expect(plansOnSaleReachedNote(5, 3)).toBe(
      "There isn\u2019t room to add another plan. You have 5 plans, and the subscription available today includes up to 3.",
    );
  });

  it("never reads as if a Free account already subscribes", () => {
    const note = plansOnSaleReachedNote(4, 3);
    expect(note).not.toMatch(/your subscription|a subscription includes/i);
  });

  it("opens gently, hurries nobody and sells nothing", () => {
    const note = plansOnSaleReachedNote(5, 3);
    expect(note).not.toMatch(/you can\u2019t|upgrade|right now|!/i);
  });

  it("uses the singular for one plan", () => {
    expect(plansOnSaleReachedNote(1, 1)).toContain("You have 1 plan,");
  });
});

describe("planLimitRefusalNote", () => {
  it("names the server's number without naming a subscription", () => {
    expect(planLimitRefusalNote(3)).toBe(
      "Your account includes 3 plans, and you\u2019ve reached that number.",
    );
    expect(planLimitRefusalNote(1)).toContain("includes 1 plan,");
    expect(planLimitRefusalNote(3)).not.toMatch(/subscri|upgrade/i);
  });

  it("gives both numbers when the account owns more than it includes", () => {
    expect(planLimitRefusalNote(1, 3)).toBe(
      "Your account includes 1 plan, and you already have 3.",
    );
    expect(planLimitRefusalNote(3, 5)).toBe(
      "Your account includes 3 plans, and you already have 5.",
    );
  });

  it("says the number is reached when the count matches or is unknown", () => {
    const reached =
      "Your account includes 3 plans, and you\u2019ve reached that number.";
    expect(planLimitRefusalNote(3, 3)).toBe(reached);
    expect(planLimitRefusalNote(3, null)).toBe(reached);
  });

  it("falls back to the wording without a number", () => {
    expect(planLimitRefusalNote(null)).toBe(PLAN_LIMIT_NOTE_TIER_UNKNOWN);
    expect(planLimitRefusalNote(0)).toBe(PLAN_LIMIT_NOTE_TIER_UNKNOWN);
    expect(planLimitRefusalNote(null, 4)).toBe(PLAN_LIMIT_NOTE_TIER_UNKNOWN);
  });
});

describe("planLimitNoteFor", () => {
  const subscriber = account({
    isFree: false,
    ownedPlanCount: 3,
    plansIncluded: 3,
  });

  it("tells a subscriber how many plans the subscription includes", () => {
    expect(planLimitNoteFor(subscriber)).toBe(planLimitNote(3));
  });

  it("names no subscription while it is unknown", () => {
    expect(planLimitNoteFor(account({ isKnown: false }))).toBe(
      PLAN_LIMIT_NOTE_TIER_UNKNOWN,
    );
  });

  it("uses the real plan count for a Free account that owns every plan on sale", () => {
    expect(planLimitNoteFor(account({ ownedPlanCount: 3 }))).toBe(
      "There isn\u2019t room to add another plan. You have 3 plans, and the subscription available today includes up to 3.",
    );
    expect(
      planLimitNoteFor(account({ ownedPlanCount: 5, plansOnSale: 5 })),
    ).toBe(
      "There isn\u2019t room to add another plan. You have 5 plans, and the subscription available today includes up to 5.",
    );
    expect(planLimitNoteFor(account({ ownedPlanCount: 4 }))).toBe(
      "There isn\u2019t room to add another plan. You have 4 plans, and the subscription available today includes up to 3.",
    );
  });

  it("tells a known Free account the server refused what its account includes", () => {
    // Reached only if a screen asks for the note; the paywall opens first.
    const free = account({ ownedPlanCount: 1 });
    const refusal = { plansIncluded: 1, ownedPlanCount: 1 };
    expect(planLimitResponse(free, refusal)).toBe("paywall");
    expect(planLimitNoteFor(free, refusal)).toBe(
      "Your account includes 1 plan, and you\u2019ve reached that number.",
    );
  });

  it("uses the server's numbers when it refuses a known Free account", () => {
    // The app had loaded two plans; the server counts four, and says the
    // account includes one. A subscription on sale includes three, so the
    // paywall has nothing to offer and the note takes over.
    const free = account({ ownedPlanCount: 2 });
    const refusal = { plansIncluded: 1, ownedPlanCount: 4 };
    expect(planLimitResponse(free, refusal)).toBe("note");
    expect(planLimitNoteFor(free, refusal)).toBe(
      "There isn\u2019t room to add another plan. You have 4 plans, and the subscription available today includes up to 3.",
    );
  });

  it("tells a subscriber who owns more than the subscription includes both numbers", () => {
    // A five-plan subscription became a three-plan one; the five plans stay.
    const overLimit = account({
      isFree: false,
      ownedPlanCount: 5,
      plansIncluded: 3,
    });
    expect(planLimitNoteFor(overLimit)).toBe(
      "Your subscription includes 3 plans, and you already have 5.",
    );
    // The same two numbers the server's refusal gives
    expect(
      planLimitNoteFor(overLimit, { plansIncluded: 3, ownedPlanCount: 5 }),
    ).toBe("Your account includes 3 plans, and you already have 5.");
  });

  it("never tells a subscriber what a subscription on sale includes", () => {
    const family = account({
      isFree: false,
      ownedPlanCount: 5,
      plansIncluded: 5,
    });
    expect(planLimitNoteFor(family)).toBe(planLimitNote(5));
  });

  it("uses the server's numbers after a refusal, not the ones loaded before", () => {
    // The app had loaded a subscription with three plans, all in use; the
    // server now says the account includes one. Three plans are still on
    // the list, so the note gives both numbers.
    expect(
      planLimitNoteFor(subscriber, { plansIncluded: 1, ownedPlanCount: 1 }),
    ).toBe("Your account includes 1 plan, and you already have 3.");
    expect(
      planLimitNoteFor(account({ isKnown: false }), {
        plansIncluded: 3,
        ownedPlanCount: 3,
      }),
    ).toBe(
      "Your account includes 3 plans, and you\u2019ve reached that number.",
    );
  });

  it("falls back to wording without a number when a refusal carries none", () => {
    expect(
      planLimitNoteFor(subscriber, {
        plansIncluded: null,
        ownedPlanCount: null,
      }),
    ).toBe(PLAN_LIMIT_NOTE_TIER_UNKNOWN);
  });
});

describe("isDroppedWhenLimitChanges", () => {
  it("drops only the note worded from numbers the app had loaded", () => {
    expect(isDroppedWhenLimitChanges("limit")).toBe(true);
  });

  it("keeps a refusal note, whose own refresh is what changes the numbers", () => {
    expect(isDroppedWhenLimitChanges("refusal")).toBe(false);
  });

  it("keeps an error until the next try", () => {
    expect(isDroppedWhenLimitChanges("error")).toBe(false);
  });
});

describe("coversLimitNote", () => {
  const limitNote = planLimitNote(3);

  it("is false with no note under the action", () => {
    expect(coversLimitNote(null, limitNote)).toBe(false);
  });

  it("lets a refusal note stand in for the usual one, whatever its words", () => {
    const refusal = {
      kind: "refusal" as const,
      message: planLimitRefusalNote(1, 3),
    };
    expect(refusal.message).not.toBe(limitNote);
    expect(coversLimitNote(refusal, limitNote)).toBe(true);
  });

  it("covers the usual note when the words are the same", () => {
    expect(
      coversLimitNote({ kind: "limit", message: limitNote }, limitNote),
    ).toBe(true);
  });

  it("leaves the usual note showing beside an unrelated message", () => {
    expect(
      coversLimitNote(
        { kind: "error", message: "Please try again in a moment." },
        limitNote,
      ),
    ).toBe(false);
    expect(
      coversLimitNote({ kind: "limit", message: planLimitNote(5) }, limitNote),
    ).toBe(false);
  });
});
