import { FALLBACK_TIERS, planLimitsFrom } from "@/lib/paywall";

import { comparisonRows, formatPlansIncluded, plansPhrase } from "./features";

const limits = planLimitsFrom(FALLBACK_TIERS);

describe("formatPlansIncluded", () => {
  it("counts the account's first plan, which the quota leaves out", () => {
    expect(formatPlansIncluded(0)).toBe("1");
    expect(formatPlansIncluded(2)).toBe("3");
  });

  it("says when there is no limit", () => {
    expect(formatPlansIncluded(-1)).toBe("Unlimited");
  });
});

describe("plansPhrase", () => {
  it("words each kind of limit", () => {
    expect(plansPhrase(2)).toBe("Up to 3 plans");
    expect(plansPhrase(0)).toBe("1 plan");
    expect(plansPhrase(-1)).toBe("Unlimited plans");
  });
});

describe("comparisonRows", () => {
  it("ends with how many plans each tier includes", () => {
    const rows = comparisonRows(limits);
    expect(rows[rows.length - 1]).toEqual({
      label: "Plans",
      free: "1",
      individual: "3",
    });
  });

  it("drops the plans row when both tiers include the same number", () => {
    const sameOnBoth = {
      free: { ...limits.free, family_profiles: 2 },
      individual: limits.individual,
    };
    expect(
      comparisonRows(sameOnBoth).some((row) => row.label === "Plans"),
    ).toBe(false);
  });

  it("takes the plans label from the offering when one is set", () => {
    const rows = comparisonRows(limits, {
      family_profiles: { label: "Plans in your account" },
    });
    expect(rows[rows.length - 1].label).toBe("Plans in your account");
  });

  it("keeps the other rows as they were", () => {
    expect(comparisonRows(limits).map((row) => row.label)).toEqual([
      "Important information items",
      "Wishes & guidance pages",
      "Legacy messages",
      "Trusted contacts",
      "Document & media storage",
      "Plans",
    ]);
  });
});
