// planKeys is imported only for its error class. Its native modules and the
// logger (which loads Sentry) can't load under Jest, so they are stubbed;
// nothing here calls them.
jest.mock("react-native-quick-crypto", () => ({
  __esModule: true,
  default: {},
}));
jest.mock("expo-secure-store", () => ({ __esModule: true }));
jest.mock("@/lib/crypto/deviceLabel", () => ({ getDeviceLabel: () => "" }));
jest.mock("@/lib/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { ApiClientError } from "@/api/errors";
import type { Plan } from "@/api/types";
import { DeviceKeyRevokedError } from "@/lib/crypto/planKeys";

import {
  calledNameExample,
  calledNamePlaceholder,
  describePlanSubject,
  DEVICE_REMOVED_MESSAGE,
  EMPTY_PLAN_SUBJECT,
  getRelationshipLabel,
  isBlankName,
  isDeviceRemovedError,
  isOwnEmailRefusal,
  isPlanRelationship,
  isPlanSubjectValid,
  OWN_EMAIL_MESSAGE,
  OWN_EMAIL_REFUSED_MESSAGE,
  PLAN_RELATIONSHIP_OPTIONS,
  planSubjectValuesFrom,
  planDetailsErrorMessage,
  toPlanSubjectInput,
  tidyDisplayName,
  tidyOptionalName,
  validateDisplayName,
  validateOptionalName,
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
    ).toMatch(/web link or an email address/);
    expect(
      validatePlanSubject(values({ lastName: "a".repeat(61) })).lastName,
    ).toMatch(/60 characters/);
  });

  it("checks the email the way the API does", () => {
    for (const email of [
      "linda@example",
      "linda@@example.com",
      ".linda@example.com",
      "lin..da@example.com",
      "linda@example.c",
      "linda@-example.com",
      "li nda@example.com",
    ]) {
      expect(validatePlanSubject(values({ email })).email).toBeDefined();
    }
    for (const email of [
      "linda@example.com",
      "linda.ray+plans@mail.example.org",
      "o'neil@example.co",
    ]) {
      expect(validatePlanSubject(values({ email })).email).toBeUndefined();
    }
  });

  it("doesn't count pasted hidden characters against a name", () => {
    expect(
      validatePlanSubject(values({ calledName: "Mo\u200Bm" })).calledName,
    ).toBeUndefined();
  });

  it("treats an optional field that only holds invisible characters as empty", () => {
    // A pasted zero-width space, a blank filler, a lone joiner: the field
    // looks empty, so nothing blocks the save.
    for (const invisible of ["\u200B", "\u3164", " \u200B\u2800 ", "\u200D"]) {
      const errors = validatePlanSubject(
        values({ lastName: invisible, calledName: invisible }),
      );
      expect(errors).toEqual({});
    }
  });

  it("asks for the first name when it only holds invisible characters", () => {
    for (const invisible of ["\u200B", "\u3164", "\u200D", "\uFE0F"]) {
      expect(
        validatePlanSubject(values({ firstName: invisible })).firstName,
      ).toBe("Please add their first name.");
    }
  });

  it("refuses the user's own email, in any letter case", () => {
    const ownEmail = "sam@example.com";
    const message =
      "That’s your own email. You can leave this blank if they don’t have one.";
    expect(OWN_EMAIL_MESSAGE).toBe(message);
    for (const email of ["sam@example.com", " Sam@Example.COM "]) {
      expect(validatePlanSubject(values({ email }), ownEmail).email).toBe(
        message,
      );
    }
    expect(
      validatePlanSubject(
        values({ email: "sam@example.com" }),
        " SAM@example.com ",
      ).email,
    ).toBe(message);
  });

  it("accepts another email, or any email when the user's own isn't known", () => {
    expect(
      validatePlanSubject(
        values({ email: "linda@example.com" }),
        "sam@example.com",
      ).email,
    ).toBeUndefined();
    for (const ownEmail of [undefined, null, "", "  "]) {
      expect(
        validatePlanSubject(values({ email: "sam@example.com" }), ownEmail)
          .email,
      ).toBeUndefined();
    }
    // A blank field is never the user's own email
    expect(
      validatePlanSubject(values({ email: "" }), "").email,
    ).toBeUndefined();
  });
});

describe("names with nothing to see in an optional field", () => {
  it("counts spaces and invisible characters as blank", () => {
    for (const blank of [
      "",
      "   ",
      "\u200B",
      "\u3164",
      "\u200D",
      "\u200C \uFE0F",
    ]) {
      expect(isBlankName(blank)).toBe(true);
    }
    for (const name of ["Mom", "♥", "Mo\u200Bm", "\u{1F468}\u200D\u{1F469}"]) {
      expect(isBlankName(name)).toBe(false);
    }
  });

  it("passes a blank optional name and checks any other", () => {
    expect(validateOptionalName("\u200B", 60)).toBeUndefined();
    expect(validateOptionalName("\u200D", 60)).toBeUndefined();
    expect(validateOptionalName("www.example.com", 60)).toMatch(
      /web link or an email address/,
    );
    // A lone accent can be seen, so it is still checked
    expect(validateOptionalName("\u0301", 60)).toMatch(/at least one letter/);
  });

  it("saves a blank optional name as null", () => {
    expect(tidyOptionalName("\u200D")).toBeNull();
    expect(tidyOptionalName(" \u200B ")).toBeNull();
    expect(tidyOptionalName(" Mo\u200Bm ")).toBe("Mom");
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

  it("checks the name without its hidden characters", () => {
    // Fine once the hidden characters are gone
    expect(validateDisplayName("Mo\u200Bm", 60)).toBeUndefined();
    expect(validateDisplayName("Mom\u202E", 60)).toBeUndefined();
    // 40 visible characters with a hidden one still fit in 40
    expect(validateDisplayName(`${"a".repeat(40)}\u200B`, 40)).toBeUndefined();
    // Nothing left to see. An optional field treats this as blank instead
    // (validateOptionalName); a caller that requires the name gets a message.
    expect(validateDisplayName("\u3164", 60)).toMatch(/at least one letter/);
    expect(validateDisplayName("\u200B\u2800", 60)).toMatch(
      /at least one letter/,
    );
    // A link split by a hidden character is still a link
    expect(validateDisplayName("exam\u200Bple.com", 60)).toMatch(
      /web link or an email address/,
    );
    expect(validateDisplayName("www\u2060.example", 60)).toMatch(
      /web link or an email address/,
    );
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
      "tel:5550100",
      "bit.ly",
      "evil.co",
      "join us at evil.me",
      "evil.ru",
      "evil.cn",
      "evil.top",
      "evil.dev",
      "goo.gl",
      "x.com",
      "evil.de?x=1",
      "evil.dev:8080/x",
      "evil.xn--p1ai",
      "skype:someone",
      "see mr.evil.ly now",
      "1.2.3.4/x",
    ];
    for (const name of links) {
      expect(validateDisplayName(name, 60)).toMatch(
        /web link or an email address/,
      );
    }
  });

  it("gives advice that holds for a link with no period in it", () => {
    // "Add a space after the period" was no help for these
    for (const name of ["tel:5550100", "skype:someone", "mailto:sam"]) {
      const message = validateDisplayName(name, 60);
      expect(message).toBe(
        "This looks like a web link or an email address. Please write it a different way.",
      );
      expect(message).not.toMatch(/period|space/i);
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
      "A.Ru",
      "D.Link",
      "A.Dev",
      "Dr.Ly",
      "Mrs.Co",
      "Dr.Who?",
      "Mom @ home",
      "Mom/Dad",
      "Tel: Oma",
      "Dad's file: house & taxes",
      "Mom 3.5/5",
      "Jan.1/2026",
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

describe("planDetailsErrorMessage", () => {
  it("explains a deactivated device instead of asking to try again", () => {
    // The error plan setup really throws, so renaming the class can't
    // quietly turn this message off (it is matched by name).
    const deactivated = new DeviceKeyRevokedError();
    expect(isDeviceRemovedError(deactivated)).toBe(true);
    expect(isDeviceRemovedError(new Error("offline"))).toBe(false);
    expect(planDetailsErrorMessage(deactivated, "Try again.")).toBe(
      DEVICE_REMOVED_MESSAGE,
    );
    expect(DEVICE_REMOVED_MESSAGE).toBe(
      "This device was deactivated, so it can’t add a plan. To set it up again, open the menu and choose My Devices.",
    );
    // Signing out and back in doesn't bring a deactivated device back
    expect(DEVICE_REMOVED_MESSAGE).not.toMatch(/sign out|sign back in/i);
  });

  it("names the field when the API refuses the user's own email", () => {
    // The API's sentence, with the straight apostrophes it sends
    const refusal = new ApiClientError(
      "That's your own email. Leave it blank if they don't have one.",
      400,
    );
    expect(isOwnEmailRefusal(refusal)).toBe(true);
    // Shown at the bottom of the form, away from the field: no "this"
    const message = planDetailsErrorMessage(refusal, "Try again.");
    expect(message).toBe(OWN_EMAIL_REFUSED_MESSAGE);
    expect(message).toBe(
      "Their email is the same as yours. You can leave it blank if they don’t have one.",
    );
    expect(message).not.toMatch(/\bthis\b/i);
    // Curly apostrophes match too
    expect(
      isOwnEmailRefusal(new ApiClientError("That’s your own email.", 400)),
    ).toBe(true);
  });

  it("doesn't take another refusal for the own-email one", () => {
    expect(isOwnEmailRefusal(new ApiClientError("Bad Request", 400))).toBe(
      false,
    );
    expect(
      isOwnEmailRefusal(new ApiClientError("That's your own email.", 500)),
    ).toBe(false);
    expect(isOwnEmailRefusal(new Error("That's your own email."))).toBe(false);
  });

  const fallback = "Please try again in a moment.";

  it("asks for a second look when the API refused the details", () => {
    expect(
      planDetailsErrorMessage(new ApiClientError("Bad Request", 400), fallback),
    ).toBe(
      "Something in these details wasn’t accepted. Please check them, then try again.",
    );
  });

  it("keeps the screen's own message for anything else", () => {
    expect(
      planDetailsErrorMessage(
        new ApiClientError("Server error", 500),
        fallback,
      ),
    ).toBe(fallback);
    expect(planDetailsErrorMessage(new Error("offline"), fallback)).toBe(
      fallback,
    );
  });
});

describe("tidyDisplayName", () => {
  it("trims and makes a run of spaces one space", () => {
    expect(tidyDisplayName("  Mary   Ann  ")).toBe("Mary Ann");
    expect(tidyDisplayName("   ")).toBe("");
  });

  it("removes characters nobody can see", () => {
    expect(tidyDisplayName("Mo\u200Bm")).toBe("Mom"); // zero-width space
    expect(tidyDisplayName("\u200ELinda\u200F")).toBe("Linda"); // bidi marks
    expect(tidyDisplayName("Mom\u202Egnp.exe")).toBe("Momgnp.exe"); // override
    expect(tidyDisplayName("Lin\u00ADda\u2060")).toBe("Linda"); // soft hyphen, word joiner
    expect(tidyDisplayName("\uFEFFLinda")).toBe("Linda"); // byte order mark
    expect(tidyDisplayName("Lin\u{E0041}da")).toBe("Linda"); // stray tag character
    expect(tidyDisplayName("Linda\u2800\u3164")).toBe("Linda"); // blank symbols
  });

  it("turns a line break or tab into a space", () => {
    expect(tidyDisplayName("Mary\nAnn")).toBe("Mary Ann");
    expect(tidyDisplayName("Mary\r\n\tAnn\u2028Ray")).toBe("Mary Ann Ray");
  });

  it("keeps the joiners and flags names can have", () => {
    const persian = "می\u200Cخواهم";
    const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    const scotland =
      "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}";
    expect(tidyDisplayName(persian)).toBe(persian);
    expect(tidyDisplayName(`Mom ${family}`)).toBe(`Mom ${family}`);
    expect(tidyDisplayName(`Gran ${scotland}`)).toBe(`Gran ${scotland}`);
    // Tag characters that don't spell one of the three flags are removed
    expect(
      tidyDisplayName("\u{1F3F4}\u{E0065}\u{E0076}\u{E0069}\u{E006C}\u{E007F}"),
    ).toBe("\u{1F3F4}");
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

  it("sends an optional field that only holds invisible characters as null", () => {
    expect(
      toPlanSubjectInput(values({ lastName: "\u200D", calledName: "\u200B" })),
    ).toMatchObject({ forLastName: null, forCalledName: null });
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
