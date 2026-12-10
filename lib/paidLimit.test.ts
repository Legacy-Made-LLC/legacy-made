import { paidLimitCopy, planLimitNote } from "./paidLimit";

describe("paidLimitCopy", () => {
  it("names the trusted-contact limit and never mentions upgrading", () => {
    const copy = paidLimitCopy("trusted_limit_reached", {
      trustedContactsLimit: 3,
    });
    expect(copy.message).toContain("includes 3 trusted contacts");
    expect(`${copy.title} ${copy.message}`).not.toMatch(/upgrade|subscribe/i);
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
    ).toContain("10 GB of secure storage");
  });

  it("names the number of plans and never mentions upgrading", () => {
    const copy = paidLimitCopy("plan_limit_reached", { plansIncluded: 3 });
    expect(copy.message).toContain("includes 3 plans");
    expect(`${copy.title} ${copy.message}`).not.toMatch(/upgrade|subscribe/i);
  });

  it("has a generic fallback for other placements", () => {
    expect(paidLimitCopy("wishes_limit_reached").title).toBe(
      "You've Reached Your Plan's Limit",
    );
    expect(paidLimitCopy(undefined).title).toBe(
      "You've Reached Your Plan's Limit",
    );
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
