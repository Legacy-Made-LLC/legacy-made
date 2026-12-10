import {
  paidLimitCopy,
  PLAN_LIMIT_NOTE_TIER_UNKNOWN,
  planLimitNote,
  planLimitResponse,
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
  });
});

describe("planLimitResponse", () => {
  it("opens the paywall for a Free account", () => {
    expect(planLimitResponse({ isKnown: true, isFree: true })).toBe("paywall");
  });

  it("shows a subscriber a note", () => {
    expect(planLimitResponse({ isKnown: true, isFree: false })).toBe("note");
  });

  it("shows a note while the subscription is unknown, whatever the defaults say", () => {
    expect(planLimitResponse({ isKnown: false, isFree: true })).toBe("note");
    expect(planLimitResponse({ isKnown: false, isFree: false })).toBe("note");
  });

  it("has a note for an unknown subscription that doesn't mention one", () => {
    expect(PLAN_LIMIT_NOTE_TIER_UNKNOWN).not.toMatch(/subscri|upgrade/i);
  });
});
