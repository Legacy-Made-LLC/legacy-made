import type { PlanIntent } from "@/data/OnboardingContext";

import {
  parseStoredPlanIntent,
  PLAN_INTENT_MAX_AGE_MS,
  planDetailsForIntent,
  serializePlanIntent,
} from "./planIntent";

describe("planDetailsForIntent", () => {
  it("asks for the user's own plan", () => {
    expect(planDetailsForIntent({ planningFor: "self" })).toEqual({
      planType: "self",
    });
  });

  it("asks for a plan for the person being helped", () => {
    expect(
      planDetailsForIntent({
        planningFor: "other",
        forName: " Linda ",
        forRelationship: "mother",
      }),
    ).toEqual({
      planType: "dependent",
      forName: "Linda",
      forRelationship: "mother",
    });
  });

  it("asks for no plan for an invited person or no answer", () => {
    expect(planDetailsForIntent({ planningFor: "invited" })).toBeNull();
    expect(planDetailsForIntent(null)).toBeNull();
  });
});

describe("stored plan intent", () => {
  const savedAt = Date.parse("2026-12-09T12:00:00.000Z");
  const forLinda: PlanIntent = {
    planningFor: "other",
    forName: "Linda",
    forRelationship: "mother",
  };

  it("reads back each kind of answer", () => {
    const answers: PlanIntent[] = [
      { planningFor: "self" },
      { planningFor: "invited" },
      forLinda,
    ];
    for (const answer of answers) {
      expect(
        parseStoredPlanIntent(
          serializePlanIntent(answer, savedAt),
          savedAt + 1000,
        ),
      ).toEqual(answer);
    }
  });

  it("returns nothing when nothing is stored", () => {
    expect(parseStoredPlanIntent(undefined, savedAt)).toBeNull();
    expect(parseStoredPlanIntent("", savedAt)).toBeNull();
  });

  it("uses an answer up to the age limit and no longer", () => {
    const stored = serializePlanIntent(forLinda, savedAt);
    expect(
      parseStoredPlanIntent(stored, savedAt + PLAN_INTENT_MAX_AGE_MS),
    ).toEqual(forLinda);
    expect(
      parseStoredPlanIntent(stored, savedAt + PLAN_INTENT_MAX_AGE_MS + 1),
    ).toBeNull();
  });

  it("ignores an answer dated in the future", () => {
    expect(
      parseStoredPlanIntent(
        serializePlanIntent(forLinda, savedAt),
        savedAt - 1,
      ),
    ).toBeNull();
  });

  it("ignores text that isn't a stored answer", () => {
    const notAnswers = [
      "not json",
      "null",
      "[]",
      JSON.stringify({ savedAt }),
      JSON.stringify({ intent: { planningFor: "self" } }),
      JSON.stringify({ intent: { planningFor: "self" }, savedAt: "now" }),
      JSON.stringify({ intent: { planningFor: "everyone" }, savedAt }),
      JSON.stringify({ intent: "self", savedAt }),
    ];
    for (const raw of notAnswers) {
      expect(parseStoredPlanIntent(raw, savedAt)).toBeNull();
    }
  });

  it("ignores a plan for someone with a name or relationship the app wouldn't accept", () => {
    const badSubjects = [
      { forName: "", forRelationship: "mother" },
      { forName: "   ", forRelationship: "mother" },
      { forName: 42, forRelationship: "mother" },
      { forName: "www.example.com", forRelationship: "mother" },
      { forName: "L".repeat(500), forRelationship: "mother" },
      { forName: "Linda", forRelationship: "boss" },
      { forName: "Linda" },
    ];
    for (const subject of badSubjects) {
      const raw = JSON.stringify({
        intent: { planningFor: "other", ...subject },
        savedAt,
      });
      expect(parseStoredPlanIntent(raw, savedAt)).toBeNull();
    }
  });

  it("drops fields a stored answer shouldn't have", () => {
    const raw = JSON.stringify({
      intent: { planningFor: "self", forName: "Linda", deks: [] },
      savedAt,
    });
    expect(parseStoredPlanIntent(raw, savedAt)).toEqual({
      planningFor: "self",
    });
  });
});
