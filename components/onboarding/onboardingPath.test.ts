import {
  buildPendingContact,
  buildPlanIntent,
  getContactRole,
  getOnboardingProgress,
  isAboutThemComplete,
  ONBOARDING_SCREENS,
  SUBJECT_FIRST_NAME_MAX_LENGTH,
  SUBJECT_RELATIONSHIP_OPTIONS,
  validateSubjectFirstName,
} from "./onboardingPath";

describe("getOnboardingProgress", () => {
  it("fills the first dot on the first screen with dots", () => {
    expect(getOnboardingProgress("self", "who-for")).toEqual({
      currentStep: 1,
      totalSteps: 9,
    });
  });

  it("shows the self path's count before a path is chosen", () => {
    expect(getOnboardingProgress(null, "who-for")).toEqual(
      getOnboardingProgress("self", "who-for"),
    );
  });

  it("gives the caregiver path one more dot than the self path", () => {
    const selfTotal = getOnboardingProgress("self", "scattered").totalSteps;
    const otherTotal = getOnboardingProgress("other", "scattered").totalSteps;

    expect(otherTotal).toBe(selfTotal + 1);
  });

  it("counts 'About them' as the caregiver's second screen", () => {
    expect(getOnboardingProgress("other", "about-them").currentStep).toBe(2);
    expect(getOnboardingProgress("other", "scattered").currentStep).toBe(3);
    expect(getOnboardingProgress("self", "scattered").currentStep).toBe(2);
  });

  it("fills every dot on the last screen of each path", () => {
    for (const planningFor of ["self", "other", "invited"] as const) {
      const { currentStep, totalSteps } = getOnboardingProgress(
        planningFor,
        "verify-otp",
      );
      expect(currentStep).toBe(totalSteps);
    }
  });

  it("moves forward one dot per screen on every path", () => {
    for (const planningFor of ["self", "other", "invited"] as const) {
      const steps = ONBOARDING_SCREENS[planningFor].map(
        (screen) => getOnboardingProgress(planningFor, screen).currentStep,
      );
      expect(steps).toEqual(steps.map((_, index) => index + 1));
    }
  });

  it("gives an invited person only the screens they see", () => {
    expect(getOnboardingProgress("invited", "account-creation")).toEqual({
      currentStep: 2,
      totalSteps: 3,
    });
  });

  it("counts a screen that is off the chosen path on the longest path", () => {
    expect(getOnboardingProgress("invited", "pillars")).toEqual(
      getOnboardingProgress("other", "pillars"),
    );
  });
});

describe("SUBJECT_RELATIONSHIP_OPTIONS", () => {
  it("offers the five relationships with everyday labels", () => {
    expect(SUBJECT_RELATIONSHIP_OPTIONS).toEqual([
      { value: "mother", label: "Mom" },
      { value: "father", label: "Dad" },
      { value: "spouse_partner", label: "Spouse or partner" },
      { value: "grandparent", label: "Grandparent" },
      { value: "other", label: "Other" },
    ]);
  });
});

describe("validateSubjectFirstName", () => {
  it("accepts an ordinary name and a blank field", () => {
    expect(validateSubjectFirstName("Linda")).toBeUndefined();
    expect(validateSubjectFirstName("Mary-Anne O’Neil")).toBeUndefined();
    expect(validateSubjectFirstName("")).toBeUndefined();
  });

  it("accepts a name with a pasted line break, which is saved as a space", () => {
    expect(validateSubjectFirstName("Mary\nAnne")).toBeUndefined();
  });

  it("rejects what the API would reject", () => {
    expect(validateSubjectFirstName("www.example.com")).toBeDefined();
    expect(
      validateSubjectFirstName("a".repeat(SUBJECT_FIRST_NAME_MAX_LENGTH + 1)),
    ).toBeDefined();
  });
});

describe("isAboutThemComplete", () => {
  it("needs both a first name and a relationship", () => {
    expect(
      isAboutThemComplete({
        subjectFirstName: "Linda",
        subjectRelationship: "mother",
      }),
    ).toBe(true);
    expect(
      isAboutThemComplete({
        subjectFirstName: "   ",
        subjectRelationship: "mother",
      }),
    ).toBe(false);
    expect(
      isAboutThemComplete({
        subjectFirstName: "Linda",
        subjectRelationship: "",
      }),
    ).toBe(false);
  });

  it("is not complete with a name the API would reject", () => {
    expect(
      isAboutThemComplete({
        subjectFirstName: "http://example.com",
        subjectRelationship: "other",
      }),
    ).toBe(false);
  });
});

describe("buildPlanIntent", () => {
  const noSubject = { subjectFirstName: "", subjectRelationship: "" } as const;

  it("asks for nothing before a path is chosen", () => {
    expect(buildPlanIntent({ planningFor: null, ...noSubject })).toBeNull();
  });

  it("asks for the user's own plan", () => {
    expect(buildPlanIntent({ planningFor: "self", ...noSubject })).toEqual({
      planningFor: "self",
    });
  });

  it("ignores leftover 'About them' answers on the self path", () => {
    expect(
      buildPlanIntent({
        planningFor: "self",
        subjectFirstName: "Linda",
        subjectRelationship: "mother",
      }),
    ).toEqual({ planningFor: "self" });
  });

  it("asks for no plan for an invited person", () => {
    expect(buildPlanIntent({ planningFor: "invited", ...noSubject })).toEqual({
      planningFor: "invited",
    });
  });

  it("asks for a plan for the person being helped, with the name trimmed", () => {
    expect(
      buildPlanIntent({
        planningFor: "other",
        subjectFirstName: "  Linda ",
        subjectRelationship: "mother",
      }),
    ).toEqual({
      planningFor: "other",
      forName: "Linda",
      forRelationship: "mother",
    });
  });

  it("asks for nothing when the caregiver path has no usable answers", () => {
    expect(buildPlanIntent({ planningFor: "other", ...noSubject })).toBeNull();
    expect(
      buildPlanIntent({
        planningFor: "other",
        subjectFirstName: "Linda",
        subjectRelationship: "",
      }),
    ).toBeNull();
  });
});

describe("getContactRole", () => {
  it("asks a caregiver who takes the lead themselves for a backup", () => {
    expect(getContactRole("other", "me")).toBe("backup");
  });

  it("asks everyone else for the person who takes the lead", () => {
    expect(getContactRole("other", "someone_else")).toBe("lead");
    expect(getContactRole("other", null)).toBe("lead");
    expect(getContactRole("self", null)).toBe("lead");
    // A stale answer from an earlier trip down the caregiver path.
    expect(getContactRole("self", "me")).toBe("lead");
    expect(getContactRole(null, null)).toBe("lead");
  });
});

describe("buildPendingContact", () => {
  const typedContact = {
    contactFirstName: " Sam ",
    contactLastName: " Rivera ",
    contactRelationship: " Brother ",
    contactPhone: "",
    contactEmail: "",
  };

  it("keeps the person who takes the lead on a plan of the user's own", () => {
    expect(
      buildPendingContact({
        planningFor: "self",
        leadChoice: null,
        ...typedContact,
      }),
    ).toEqual({
      role: "lead",
      firstName: "Sam",
      lastName: "Rivera",
      relationship: "Brother",
      phone: undefined,
      email: undefined,
    });
  });

  it("keeps a caregiver's backup as a backup", () => {
    expect(
      buildPendingContact({
        planningFor: "other",
        leadChoice: "me",
        ...typedContact,
        contactPhone: " 555-0100 ",
        contactEmail: " sam@example.com ",
      }),
    ).toEqual({
      role: "backup",
      firstName: "Sam",
      lastName: "Rivera",
      relationship: "Brother",
      phone: "555-0100",
      email: "sam@example.com",
    });
  });

  it("keeps nothing for an invited person or before a path is chosen", () => {
    expect(
      buildPendingContact({
        planningFor: "invited",
        leadChoice: null,
        ...typedContact,
      }),
    ).toBeNull();
    expect(
      buildPendingContact({
        planningFor: null,
        leadChoice: null,
        ...typedContact,
      }),
    ).toBeNull();
  });

  it("keeps nothing when the contact step was skipped or left half done", () => {
    expect(
      buildPendingContact({
        planningFor: "self",
        leadChoice: null,
        ...typedContact,
        contactFirstName: "",
        contactLastName: "",
      }),
    ).toBeNull();
    expect(
      buildPendingContact({
        planningFor: "self",
        leadChoice: null,
        ...typedContact,
        contactLastName: "   ",
      }),
    ).toBeNull();
  });
});
