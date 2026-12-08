import { paidLimitCopy } from "./paidLimit";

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

  it("has a generic fallback for other placements", () => {
    expect(paidLimitCopy("wishes_limit_reached").title).toBe(
      "You've Reached Your Plan's Limit",
    );
    expect(paidLimitCopy(undefined).title).toBe(
      "You've Reached Your Plan's Limit",
    );
  });
});
