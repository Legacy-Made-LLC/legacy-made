import type { Plan } from "@/api/types";

import {
  calledNameExample,
  calledNamePlaceholder,
  describePlanSubject,
  EMPTY_PLAN_SUBJECT,
  getRelationshipLabel,
  isPlanRelationship,
  isPlanSubjectValid,
  PLAN_RELATIONSHIP_OPTIONS,
  planSubjectValuesFrom,
  toPlanSubjectInput,
  tidyDisplayName,
  validateDisplayName,
  validatePlanSubject,
  type PlanSubjectValues,
} from "./planSubject";

const values = (overrides: Partial<PlanSubjectValues>): PlanSubjectValues => ({
  ...EMPTY_PLAN_SUBJECT,
  firstName: "Linda",
  ...overrides,
});

describe("validatePlanSubject", () => {
  it("accepts a first name alone", () => {
    const errors = validatePlanSubject(values({}));
    expect(errors).toEqual({});
    expect(isPlanSubjectValid(errors)).toBe(true);
  });

  it("requires a first name", () => {
    expect(validatePlanSubject(values({ firstName: "  " })).firstName).toBe(
      "Please add their first name.",
    );
  });

  it("doesn't require a last name, called name, relationship or email", () => {
    const errors = validatePlanSubject(
      values({ lastName: "", calledName: "", relationship: "", email: "" }),
    );
    expect(isPlanSubjectValid(errors)).toBe(true);
  });

  it("flags an email that doesn't look like one, and only then", () => {
    expect(
      validatePlanSubject(values({ email: "linda@" })).email,
    ).toBeDefined();
    expect(
      validatePlanSubject(values({ email: " linda@example.com " })).email,
    ).toBeUndefined();
  });

  it("flags names the API would reject", () => {
    expect(
      validatePlanSubject(values({ firstName: "www.example.com" })).firstName,
    ).toMatch(/web address/);
    expect(
      validatePlanSubject(values({ lastName: "a".repeat(61) })).lastName,
    ).toMatch(/60 characters/);
    expect(
      validatePlanSubject(values({ calledName: "Mo\u200Bm" })).calledName,
    ).toMatch(/hidden characters/);
  });
});

describe("validateDisplayName", () => {
  it("passes a blank value, so optional fields can stay empty", () => {
    expect(validateDisplayName("  ", 60)).toBeUndefined();
  });

  it("allows apostrophes, hyphens and other scripts", () => {
    expect(validateDisplayName("Mom’s Wishes", 60)).toBeUndefined();
    expect(validateDisplayName("Anne-Marie O'Neil", 60)).toBeUndefined();
    expect(validateDisplayName("José 李", 60)).toBeUndefined();
  });

  it("counts length after trimming", () => {
    expect(validateDisplayName(`  ${"a".repeat(40)}  `, 40)).toBeUndefined();
    expect(validateDisplayName("a".repeat(41), 40)).toBeDefined();
  });

  it("allows the joiners real names and emoji need", () => {
    // Persian, with a zero-width non-joiner
    expect(validateDisplayName("می\u200Cخواهم", 60)).toBeUndefined();
    // Sinhala, with a zero-width joiner
    expect(validateDisplayName("ශ්\u200Dරී", 60)).toBeUndefined();
    // A family emoji, joined with zero-width joiners
    expect(
      validateDisplayName("Mom \u{1F468}\u200D\u{1F469}\u200D\u{1F467}", 60),
    ).toBeUndefined();
    // The flag of Scotland, written with tag characters
    expect(
      validateDisplayName(
        "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}",
        60,
      ),
    ).toBeUndefined();
  });

  it("rejects characters that hide or reorder text", () => {
    const hidden = [
      "Mo\u200Bm", // zero-width space
      "Mom\u202Egnp.exe", // right-to-left override
      "Mom\u2060", // word joiner
      "Mo\u2028m", // line separator
      "Mo\u2029m", // paragraph separator
      "Mo\u{E0001}m", // language tag
      "Lin\u{E0041}da", // tag character outside a flag
      "\u{1F3F4}\u{E0067}\u{E0062}", // flag with no closing tag
      "\u3164", // Hangul filler, renders as blank
      "Linda\u2800", // blank Braille pattern
      "Mo\nm",
      "Mo\tm",
    ];
    for (const name of hidden) {
      expect(validateDisplayName(name, 60)).toMatch(/hidden characters/);
    }
  });

  it("rejects a link in any letter case", () => {
    const links = [
      "see HTTPS://x.io",
      "WWW.x.io",
      "example.com",
      "Visit Bit.LY/x",
      "mailto:sam@example.org",
      "http:evil.example",
      // A joiner inside a link doesn't hide it
      "exam\u200Dple.com",
      "ww\u200Cw.example",
      "evil.com1",
      "evil\uFF0Ecom", // full-width period
      "example.dev/login",
      "sam@example.org",
      "tel:+15550100",
    ];
    for (const name of links) {
      expect(validateDisplayName(name, 60)).toMatch(/web address/);
    }
  });

  it("allows names that only look like links", () => {
    const names = [
      "Awww. Grandma",
      "J.R.R. Tolkien",
      "St. John",
      "Dr. Como",
      "Dr.Coleman",
      "N.Comăneci",
      "T.Ly",
      "J.Co",
      "Mom @ home",
      "Mom/Dad",
    ];
    for (const name of names) {
      expect(validateDisplayName(name, 60)).toBeUndefined();
    }
  });
});

describe("validateDisplayName, names with nothing to see", () => {
  it("rejects a name made only of joiners or marks", () => {
    for (const name of ["\u200D", "\u200C\u200C", "\uFE0F"]) {
      expect(validateDisplayName(name, 60)).toMatch(/at least one letter/);
    }
    expect(validateDisplayName("♥", 60)).toBeUndefined();
  });

  it("counts length after runs of spaces are collapsed", () => {
    expect(validateDisplayName(`A${" ".repeat(70)}B`, 40)).toBeUndefined();
  });
});

describe("tidyDisplayName", () => {
  it("trims and makes a run of spaces one space", () => {
    expect(tidyDisplayName("  Mary   Ann  ")).toBe("Mary Ann");
    expect(tidyDisplayName("   ")).toBe("");
  });
});

describe("toPlanSubjectInput", () => {
  it("trims text and sends blank optional fields as null", () => {
    expect(
      toPlanSubjectInput(values({ firstName: " Linda ", calledName: " Mom " })),
    ).toEqual({
      forName: "Linda",
      forLastName: null,
      forCalledName: "Mom",
      forRelationship: null,
      forEmail: null,
    });
  });

  it("round-trips a plan's details through the form", () => {
    const plan = {
      forName: "Linda",
      forLastName: "Ray",
      forCalledName: "Mom",
      forRelationship: "mother",
      forEmail: "linda@example.com",
    } as Plan;
    expect(toPlanSubjectInput(planSubjectValuesFrom(plan))).toEqual({
      forName: "Linda",
      forLastName: "Ray",
      forCalledName: "Mom",
      forRelationship: "mother",
      forEmail: "linda@example.com",
    });
  });

  it("fills blanks for a plan with nothing set", () => {
    const plan = {
      forName: null,
      forLastName: null,
      forCalledName: null,
      forRelationship: null,
      forEmail: null,
    } as Plan;
    expect(planSubjectValuesFrom(plan)).toEqual(EMPTY_PLAN_SUBJECT);
  });
});

describe("relationships", () => {
  it("labels every relationship the API knows", () => {
    expect(PLAN_RELATIONSHIP_OPTIONS.map((option) => option.value)).toEqual([
      "mother",
      "father",
      "spouse_partner",
      "grandparent",
      "other",
    ]);
    expect(getRelationshipLabel("spouse_partner")).toBe("Spouse or partner");
    expect(getRelationshipLabel(null)).toBeNull();
  });

  it("narrows picker values", () => {
    expect(isPlanRelationship("father")).toBe(true);
    expect(isPlanRelationship("")).toBe(false);
    expect(isPlanRelationship("sibling")).toBe(false);
  });

  it("suggests a called name that fits the relationship", () => {
    expect(calledNameExample("")).toBe("Mom");
    expect(calledNameExample("father")).toBe("Dad");
  });

  it("offers a placeholder for the called-name field", () => {
    expect(calledNamePlaceholder("")).toBe("e.g., Mom");
    expect(calledNamePlaceholder("grandparent")).toBe("e.g., Grandma");
    expect(calledNamePlaceholder("spouse_partner")).toBe(
      "A first name or nickname",
    );
  });
});

describe("describePlanSubject", () => {
  const managed = (overrides: Partial<Plan>): Plan =>
    ({
      planType: "dependent",
      nickname: null,
      forName: "Linda",
      forLastName: null,
      forRelationship: null,
      ...overrides,
    }) as Plan;

  it("is null for the user's own plan", () => {
    expect(describePlanSubject({ planType: "self" } as Plan)).toBeNull();
  });

  it("is null when the plan's name already says everything", () => {
    expect(describePlanSubject(managed({}))).toBeNull();
  });

  it("gives the relationship alone when the name adds nothing", () => {
    expect(describePlanSubject(managed({ forRelationship: "mother" }))).toBe(
      "Mother",
    );
  });

  it("gives the full name once there is a last name or a nickname", () => {
    expect(
      describePlanSubject(
        managed({ forLastName: "Ray", forRelationship: "mother" }),
      ),
    ).toBe("Linda Ray \u00B7 Mother");
    expect(
      describePlanSubject(managed({ nickname: "Mom\u2019s Wishes" })),
    ).toBe("Linda");
  });
});
