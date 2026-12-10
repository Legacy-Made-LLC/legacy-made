import {
  getAccountCreationCopy,
  getContactFormCopy,
  getContactIntroCopy,
  getOnboardingAudience,
  getScatteredCopy,
  getSecurityCopy,
  getSubjectWords,
  getSuccessCopy,
  type OnboardingAudience,
} from "./onboardingCopy";

const self: OnboardingAudience = { planningFor: "self" };
const forLinda = getOnboardingAudience("other", "Linda");
const forUnnamed = getOnboardingAudience("other", "");

/** Every string in a copy object, joined, for "never says X" checks. */
function allText(copy: object): string {
  return Object.values(copy)
    .flatMap((value) =>
      value !== null && typeof value === "object"
        ? Object.values(value)
        : [value],
    )
    .filter((value): value is string => typeof value === "string")
    .join(" ");
}

describe("getSubjectWords", () => {
  it("names the person by the first name that was typed", () => {
    expect(getSubjectWords(" Linda ")).toEqual({
      name: "Linda",
      possessive: "Linda’s",
      possessiveStart: "Linda’s",
    });
  });

  it("falls back to they/them only when there is no name", () => {
    expect(getSubjectWords("  ")).toEqual({
      name: "them",
      possessive: "their",
      possessiveStart: "Their",
    });
  });
});

describe("getOnboardingAudience", () => {
  it("reads as 'self' until a path is chosen", () => {
    expect(getOnboardingAudience(null, "")).toEqual(self);
    expect(getOnboardingAudience("self", "Linda")).toEqual(self);
  });

  it("carries the person's name on the caregiver path", () => {
    expect(forLinda).toEqual({
      planningFor: "other",
      subject: getSubjectWords("Linda"),
    });
  });

  it("keeps an invited person apart from both", () => {
    expect(getOnboardingAudience("invited", "")).toEqual({
      planningFor: "invited",
    });
  });
});

describe("scattered", () => {
  it("speaks to the user about their own information", () => {
    expect(getScatteredCopy(self).heading).toBe(
      "Someone would be left searching.",
    );
    expect(getScatteredCopy(self).body).toContain("your memory");
  });

  it("names the person a caregiver is helping", () => {
    const copy = getScatteredCopy(forLinda);

    expect(copy.heading).toBe("When it matters, you’d be the one searching.");
    expect(copy.body).toMatch(/^Linda’s accounts, policies and wishes/);
  });

  it("starts the sentence with 'Their' when there is no name", () => {
    expect(getScatteredCopy(forUnnamed).body).toMatch(/^Their accounts/);
  });
});

describe("security", () => {
  it("keeps today's wording for someone planning for themselves", () => {
    const copy = getSecurityCopy(self);

    expect(copy.heading).toBe("Your information stays private.");
    expect(copy.whoCanSee.title).toBe("You decide who can access it");
    expect(copy.ownership).toBe("Your information belongs to you — always.");
  });

  it("says whose information it is for a caregiver", () => {
    const copy = getSecurityCopy(forLinda);

    expect(copy.heading).toBe("Linda’s information stays private.");
    expect(copy.whoCanSee.title).toBe("You control who can see it");
    expect(copy.safeToShare.description).toContain("Linda’s information");
  });

  it("never calls a caregiver's person's information 'your information'", () => {
    expect(allText(getSecurityCopy(forLinda))).not.toMatch(/your information/i);
    expect(getSecurityCopy(forLinda).ownership).toBeNull();
  });
});

describe("contact intro", () => {
  it("asks who should take the lead", () => {
    expect(getContactIntroCopy(self).heading).toBe(
      "One important step: who should take the lead?",
    );
  });

  it("asks a caregiver who takes the lead for the person", () => {
    expect(getContactIntroCopy(forLinda).heading).toBe(
      "One important step: who takes the lead for Linda?",
    );
    expect(getContactIntroCopy(forUnnamed).heading).toBe(
      "One important step: who takes the lead for them?",
    );
  });
});

describe("contact form", () => {
  it("asks for the person to call first", () => {
    const copy = getContactFormCopy(self, "lead");

    expect(copy.title).toBe("Who should be called first?");
    expect(copy.relationshipLabel).toBe("Relationship");
    expect(copy.helper).toBe("They’ll be the first to know where to turn.");
  });

  it("asks a caregiver who leads for a backup", () => {
    const copy = getContactFormCopy(forLinda, "backup");

    expect(copy.title).toBe("Who should step in if you can’t?");
    expect(copy.subtitle).toContain("Name a backup for Linda.");
    expect(copy.helper).toBeNull();
  });

  it("asks a caregiver who doesn't lead for the person to call first", () => {
    expect(getContactFormCopy(forLinda, "lead").title).toBe(
      getContactFormCopy(self, "lead").title,
    );
  });

  it("says whose relationship is meant in someone else's plan", () => {
    expect(getContactFormCopy(forLinda, "lead").relationshipLabel).toBe(
      "Relationship to Linda",
    );
    expect(getContactFormCopy(forLinda, "backup").relationshipLabel).toBe(
      "Relationship to Linda",
    );
  });

  it("never asks someone planning for themselves for a backup", () => {
    expect(getContactFormCopy(self, "backup")).toEqual(
      getContactFormCopy(self, "lead"),
    );
  });
});

describe("success", () => {
  it("names the contact for someone planning for themselves", () => {
    const copy = getSuccessCopy(self, " Sam ");

    expect(copy.heading).toBe("Sam will know where to turn.");
    expect(copy.trustLine).toBe(
      "Sam can’t see anything yet. You choose what to share, and when.",
    );
  });

  it("names the plan for a caregiver", () => {
    expect(getSuccessCopy(forLinda, "Sam").heading).toBe(
      "You’ve started Linda’s plan.",
    );
    expect(getSuccessCopy(forUnnamed, "Sam").heading).toBe(
      "You’ve started their plan.",
    );
  });

  it("still reads well without a contact name", () => {
    const copy = getSuccessCopy(self, "");

    expect(copy.heading).toBe("You’ve taken the first step.");
    expect(copy.trustLine).toMatch(/^No one can see anything yet\./);
  });
});

describe("account creation", () => {
  it("keeps today's wording for someone planning for themselves", () => {
    expect(getAccountCreationCopy(self).title).toBe("Tell us about you");
  });

  it("tells a caregiver where the person's plan will live", () => {
    expect(getAccountCreationCopy(forLinda).subtitle).toBe(
      "You’ll manage Linda’s plan from your account.",
    );
    expect(getAccountCreationCopy(forUnnamed).subtitle).toBe(
      "You’ll manage their plan from your account.",
    );
  });

  it("tells an invited person which email to use, and mentions no plan", () => {
    const copy = getAccountCreationCopy({ planningFor: "invited" });

    expect(copy.subtitle).toContain(
      "Use the email address your invitation was sent to.",
    );
    expect(allText(copy)).not.toMatch(/plan/i);
  });
});
