import type {
  PurchasesOffering,
  PurchasesPackage,
} from "react-native-purchases";

import {
  annualSavingsPercent,
  DEFAULT_PAYWALL_VARIANT,
  FALLBACK_TIERS,
  formatLimit,
  initialPeriod,
  listPlanOptions,
  PAYWALL_VARIANTS,
  paywallCopyFor,
  placementCopy,
  PLAN_LIMIT_PLACEMENT,
  welcomeContinueLabel,
  welcomePlanLine,
  parseEmphasis,
  parsePaywallCopy,
  parseVariant,
  planLimitsFrom,
} from "./paywall";

describe("parseVariant", () => {
  it.each(PAYWALL_VARIANTS)(
    "returns %s when given the matching string",
    (v) => {
      expect(parseVariant(v)).toBe(v);
    },
  );

  it("falls back to default for unknown strings", () => {
    expect(parseVariant("letter")).toBe(DEFAULT_PAYWALL_VARIANT);
    expect(parseVariant("")).toBe(DEFAULT_PAYWALL_VARIANT);
  });

  it("falls back to default for inherited Object property names", () => {
    // Prevents the `raw in VARIANTS` footgun where "toString" / "constructor"
    // would falsely match because of prototype lookup.
    expect(parseVariant("toString")).toBe(DEFAULT_PAYWALL_VARIANT);
    expect(parseVariant("constructor")).toBe(DEFAULT_PAYWALL_VARIANT);
    expect(parseVariant("hasOwnProperty")).toBe(DEFAULT_PAYWALL_VARIANT);
  });

  it("falls back to default for non-string inputs", () => {
    expect(parseVariant(null)).toBe(DEFAULT_PAYWALL_VARIANT);
    expect(parseVariant(undefined)).toBe(DEFAULT_PAYWALL_VARIANT);
    expect(parseVariant(42)).toBe(DEFAULT_PAYWALL_VARIANT);
    expect(parseVariant({})).toBe(DEFAULT_PAYWALL_VARIANT);
    expect(parseVariant(["editorial"])).toBe(DEFAULT_PAYWALL_VARIANT);
  });
});

const pkg = (
  identifier: string,
  price: number,
  priceString: string,
  perMonth?: string,
) =>
  ({
    identifier,
    product: {
      price,
      priceString,
      pricePerMonthString: perMonth ?? null,
    },
  }) as unknown as PurchasesPackage;

const annual = pkg("$rc_annual", 29.99, "$29.99", "$2.49");
const monthly = pkg("$rc_monthly", 2.99, "$2.99");
const offeringWith = (packages: Partial<PurchasesOffering>) =>
  ({
    annual: null,
    monthly: null,
    metadata: {},
    ...packages,
  }) as PurchasesOffering;

describe("listPlanOptions", () => {
  it("lists annual first, then monthly", () => {
    const plans = listPlanOptions(offeringWith({ annual, monthly }));
    expect(plans.map((p) => p.period)).toEqual(["year", "month"]);
    expect(plans[0]).toMatchObject({
      pkg: annual,
      priceString: "$29.99",
      perMonthString: "$2.49",
    });
    expect(plans[1]).toMatchObject({ pkg: monthly, perMonthString: null });
  });

  it("keeps working with only one package", () => {
    expect(
      listPlanOptions(offeringWith({ monthly })).map((p) => p.period),
    ).toEqual(["month"]);
    expect(
      listPlanOptions(offeringWith({ annual })).map((p) => p.period),
    ).toEqual(["year"]);
  });

  it("returns nothing without an offering or packages", () => {
    expect(listPlanOptions(null)).toEqual([]);
    expect(listPlanOptions(undefined)).toEqual([]);
    expect(listPlanOptions(offeringWith({}))).toEqual([]);
  });
});

describe("annualSavingsPercent", () => {
  it("rounds down: $29.99 a year vs $2.99 a month is 16%", () => {
    expect(
      annualSavingsPercent(listPlanOptions(offeringWith({ annual, monthly }))),
    ).toBe(16);
  });

  it.each([
    [48, 5],
    [24, 2.5],
    [4800, 500],
  ])(
    "reports an exact 20%% saving as 20, not 19 ($%s vs $%s)",
    (yearly, monthlyPrice) => {
      const a = pkg("$rc_annual", yearly, `$${yearly}`);
      const m = pkg("$rc_monthly", monthlyPrice, `$${monthlyPrice}`);
      expect(
        annualSavingsPercent(
          listPlanOptions(offeringWith({ annual: a, monthly: m })),
        ),
      ).toBe(20);
    },
  );

  it("is null without both plans", () => {
    expect(
      annualSavingsPercent(listPlanOptions(offeringWith({ annual }))),
    ).toBeNull();
  });

  it("is null when annual saves nothing", () => {
    const pricey = pkg("$rc_annual", 40, "$40.00");
    expect(
      annualSavingsPercent(
        listPlanOptions(offeringWith({ annual: pricey, monthly })),
      ),
    ).toBeNull();
  });

  it("is null for a free monthly price instead of dividing by zero", () => {
    const free = pkg("$rc_monthly", 0, "$0.00");
    expect(
      annualSavingsPercent(
        listPlanOptions(offeringWith({ annual, monthly: free })),
      ),
    ).toBeNull();
  });
});

describe("parsePaywallCopy", () => {
  it("maps the dashboard keys to copy fields", () => {
    expect(
      parsePaywallCopy({
        variant: "editorial",
        plan_name: " Plus ",
        eyebrow: " Legacy Made ",
        headline: "Lock in today\u2019s price *for good.*",
        subhead: "Plan once.",
        price_note: "Lock in $29.99 for as long as you stay subscribed",
        default_period: "month",
        features: {
          wishes: { label: "Wishes", note: "Your choices, in your words" },
        },
        welcome: { eyebrow: "Thank you", headline: "All *set*", body: "Go" },
      }),
    ).toEqual({
      planName: "Plus",
      eyebrow: "Legacy Made",
      headline: "Lock in today\u2019s price *for good.*",
      subhead: "Plan once.",
      priceNote: "Lock in $29.99 for as long as you stay subscribed",
      defaultPeriod: "month",
      features: {
        wishes: { label: "Wishes", note: "Your choices, in your words" },
      },
      welcome: { eyebrow: "Thank you", headline: "All *set*", body: "Go" },
    });
  });

  it("ignores blanks, non-strings, over-long values and inherited names", () => {
    expect(
      parsePaywallCopy({
        eyebrow: "   ",
        headline: 42,
        subhead: "x".repeat(241),
        plan_name: "x".repeat(33),
      }),
    ).toEqual({});
    expect(parsePaywallCopy(Object.create({ headline: "inherited" }))).toEqual(
      {},
    );
  });

  it("drops unknown features, unknown periods and empty nested objects", () => {
    expect(
      parsePaywallCopy({
        default_period: "week",
        features: {
          toString: { label: "x" },
          pets: { label: "Pets" },
          wishes: { label: "  " },
        },
        welcome: ["Thank you"],
      }),
    ).toEqual({});
  });

  it("reads wording for the plans row", () => {
    expect(
      parsePaywallCopy({
        features: {
          family_profiles: { label: "Plans in your account" },
        },
      }),
    ).toEqual({
      features: { family_profiles: { label: "Plans in your account" } },
    });
  });

  it("tolerates missing or malformed metadata", () => {
    expect(parsePaywallCopy(undefined)).toEqual({});
    expect(parsePaywallCopy(null)).toEqual({});
    expect(parsePaywallCopy("headline")).toEqual({});
    expect(parsePaywallCopy(["headline"])).toEqual({});
  });
});

describe("parseEmphasis", () => {
  it("accents the starred words anywhere in the line", () => {
    expect(
      parseEmphasis("Finish every *section* you\u2019ve started."),
    ).toEqual([
      { text: "Finish every ", emphasis: false },
      { text: "section", emphasis: true },
      { text: " you\u2019ve started.", emphasis: false },
    ]);
  });

  it("handles a leading, trailing or multi-line accent", () => {
    expect(parseEmphasis("A quiet gift for\n*the people you love.*")).toEqual([
      { text: "A quiet gift for\n", emphasis: false },
      { text: "the people you love.", emphasis: true },
    ]);
    expect(parseEmphasis("*Plan* once")).toEqual([
      { text: "Plan", emphasis: true },
      { text: " once", emphasis: false },
    ]);
  });

  it("keeps an unpaired asterisk literal and drops empty pairs", () => {
    expect(parseEmphasis("5* service")).toEqual([
      { text: "5* service", emphasis: false },
    ]);
    expect(parseEmphasis("a ** b")).toEqual([
      { text: "a ", emphasis: false },
      { text: " b", emphasis: false },
    ]);
  });

  it("returns plain text as one run", () => {
    expect(parseEmphasis("Plain")).toEqual([
      { text: "Plain", emphasis: false },
    ]);
  });
});

describe("initialPeriod", () => {
  const plans = listPlanOptions(offeringWith({ annual, monthly }));

  it("preselects annual by default", () => {
    expect(initialPeriod(plans, undefined)).toBe("year");
  });

  it("honors the offering's default_period when it sells that plan", () => {
    expect(initialPeriod(plans, "month")).toBe("month");
    expect(initialPeriod(plans.slice(0, 1), "month")).toBe("year");
  });
});

describe("planLimitsFrom", () => {
  it("falls back to the bundled limits while loading", () => {
    const limits = planLimitsFrom(undefined);
    expect(limits.free).toEqual(FALLBACK_TIERS[0].quotas);
    expect(limits.individual).toEqual(FALLBACK_TIERS[1].quotas);
  });

  it("prefers the API's numbers, falling back per tier", () => {
    const apiIndividual = {
      ...FALLBACK_TIERS[1],
      quotas: { ...FALLBACK_TIERS[1].quotas, trusted_contacts: 5 },
    };
    const limits = planLimitsFrom([apiIndividual]);
    expect(limits.individual.trusted_contacts).toBe(5);
    expect(limits.free).toEqual(FALLBACK_TIERS[0].quotas);
  });

  it("falls back per quota when the API leaves one out or sends no number", () => {
    // An older API's answer, without the quota for plans in the account
    const { family_profiles: _left_out, ...olderQuotas } = {
      ...FALLBACK_TIERS[1].quotas,
      trusted_contacts: 5,
    };
    const olderIndividual = JSON.parse(
      JSON.stringify({ ...FALLBACK_TIERS[1], quotas: olderQuotas }),
    );
    const limits = planLimitsFrom([olderIndividual]);
    expect(limits.individual.trusted_contacts).toBe(5);
    expect(limits.individual.family_profiles).toBe(
      FALLBACK_TIERS[1].quotas.family_profiles,
    );

    const notANumber = JSON.parse(
      JSON.stringify({
        ...FALLBACK_TIERS[1],
        quotas: { ...FALLBACK_TIERS[1].quotas, family_profiles: null },
      }),
    );
    expect(planLimitsFrom([notANumber]).individual.family_profiles).toBe(
      FALLBACK_TIERS[1].quotas.family_profiles,
    );
  });

  it("keeps -1, the API's number for no limit", () => {
    const unlimited = {
      ...FALLBACK_TIERS[1],
      quotas: { ...FALLBACK_TIERS[1].quotas, family_profiles: -1 },
    };
    expect(planLimitsFrom([unlimited]).individual.family_profiles).toBe(-1);
  });
});

describe("formatLimit", () => {
  it.each([
    ["entries", -1, "Unlimited"],
    ["trusted_contacts", 3, "3"],
    ["storage_mb", 500, "500 MB"],
    ["storage_mb", 10240, "10 GB"],
  ] as const)("formats %s %d as %s", (feature, limit, expected) => {
    expect(formatLimit(feature, limit)).toBe(expected);
  });
});

describe("welcomePlanLine", () => {
  it("names the subscription and its renewal date", () => {
    expect(welcomePlanLine("year", "2027-12-04T18:00:00Z", true)).toBe(
      "Your annual subscription renews December 4, 2027.",
    );
    expect(welcomePlanLine("month", "2027-01-04T18:00:00Z", true)).toBe(
      "Your monthly subscription renews January 4, 2027.",
    );
  });

  it("says 'active until' when it won't renew", () => {
    expect(welcomePlanLine("year", "2027-12-04T18:00:00Z", false)).toBe(
      "Your annual subscription is active until December 4, 2027.",
    );
  });

  it("stays quiet without a usable date", () => {
    expect(welcomePlanLine("year", null, true)).toBeNull();
    expect(welcomePlanLine(undefined, "not a date", true)).toBeNull();
  });
});

describe("welcomeContinueLabel", () => {
  it.each([
    ["wishes_limit_reached", "Continue to your wishes"],
    ["messages_limit_reached", "Continue to your messages"],
    ["info_limit_reached", "Continue to your information"],
    ["trusted_limit_reached", "Continue to your family"],
    ["plan_limit_reached", "Continue to your plans"],
    ["settings_upgrade", "Continue"],
    [undefined, "Continue"],
  ])("%s → %s", (placement, label) => {
    expect(welcomeContinueLabel(placement)).toBe(label);
  });
});

describe("placementCopy", () => {
  it("names the person when the app knows who the plan is for", () => {
    expect(
      placementCopy(PLAN_LIMIT_PLACEMENT, { subjectName: " Dad " }).headline,
    ).toBe("Add *Dad\u2019s plan* too.");
  });

  it("stays generic when no name is known", () => {
    for (const subjectName of [undefined, null, "  "]) {
      expect(
        placementCopy(PLAN_LIMIT_PLACEMENT, { subjectName }).headline,
      ).toBe("Room for *another plan.*");
    }
  });

  it("drops asterisks from the name so the accent still parses", () => {
    const { headline } = placementCopy(PLAN_LIMIT_PLACEMENT, {
      subjectName: "*Dad*",
    });
    expect(headline).toBe("Add *Dad\u2019s plan* too.");
    expect(
      placementCopy(PLAN_LIMIT_PLACEMENT, { subjectName: " ** " }).headline,
    ).toBe("Room for *another plan.*");
  });

  it("says how many plans upgrading includes, when known", () => {
    expect(
      placementCopy(PLAN_LIMIT_PLACEMENT, { plansIncluded: 3 }).subhead,
    ).toContain("up to 3 plans");
    expect(
      placementCopy(PLAN_LIMIT_PLACEMENT, { plansIncluded: null }).subhead,
    ).not.toMatch(/\d/);
  });

  it("marks its accent the way the headline parser expects", () => {
    const { headline } = placementCopy(PLAN_LIMIT_PLACEMENT, {
      subjectName: "Dad",
    });
    expect(parseEmphasis(headline ?? "")).toEqual([
      { text: "Add ", emphasis: false },
      { text: "Dad\u2019s plan", emphasis: true },
      { text: " too.", emphasis: false },
    ]);
  });

  it("leaves every other placement to the variant's own wording", () => {
    expect(placementCopy("trusted_limit_reached")).toEqual({});
    expect(placementCopy(undefined)).toEqual({});
  });
});

describe("paywallCopyFor", () => {
  const offeringCopy = parsePaywallCopy({
    headline: "From the dashboard",
    subhead: "Also from the dashboard",
    eyebrow: "Membership",
    plan_name: "Plus",
  });

  it("keeps the plan-limit headline and subhead over the offering's", () => {
    const copy = paywallCopyFor(offeringCopy, PLAN_LIMIT_PLACEMENT, {
      subjectName: "Dad",
      plansIncluded: 3,
    });
    expect(copy.headline).toBe("Add *Dad\u2019s plan* too.");
    expect(copy.subhead).toContain("up to 3 plans");
  });

  it("keeps the offering's other wording at the plan limit", () => {
    const copy = paywallCopyFor(offeringCopy, PLAN_LIMIT_PLACEMENT);
    expect(copy.eyebrow).toBe("Membership");
    expect(copy.planName).toBe("Plus");
  });

  it("uses the offering's wording as it is for every other placement", () => {
    expect(paywallCopyFor(offeringCopy, "trusted_limit_reached")).toEqual(
      offeringCopy,
    );
    expect(paywallCopyFor(offeringCopy, undefined)).toEqual(offeringCopy);
  });
});
