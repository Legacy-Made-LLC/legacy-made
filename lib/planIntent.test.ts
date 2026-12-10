import type { PlanIntent } from "@/data/OnboardingContext";

import {
  dropStoredPlanIntentOnUserChange,
  parseStoredPlanIntent,
  PENDING_PLAN_INTENT_KEY,
  PLAN_INTENT_MAX_AGE_MS,
  planDetailsForIntent,
  serializePlanIntent,
} from "./planIntent";
import { signedInUserChange } from "./signedInUser";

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

describe("dropStoredPlanIntentOnUserChange", () => {
  const now = Date.parse("2026-12-09T12:00:00.000Z");
  const forLinda: PlanIntent = {
    planningFor: "other",
    forName: "Linda",
    forRelationship: "mother",
  };

  /**
   * Store an answer, apply one change of signed-in user, and read it back.
   * @param previousUserId the id seen last (undefined before auth loaded)
   * @param currentUserId the id now, or null when nobody is signed in
   * @returns the answer still stored after the change, or null
   */
  const storedAnswerAfter = (
    previousUserId: string | null | undefined,
    currentUserId: string | null,
  ): PlanIntent | null => {
    const stored = new Map<string, string>([
      [PENDING_PLAN_INTENT_KEY, serializePlanIntent(forLinda, now)],
    ]);
    const storage = { remove: (key: string) => stored.delete(key) };
    dropStoredPlanIntentOnUserChange(
      storage,
      signedInUserChange(previousUserId, currentUserId),
    );
    return parseStoredPlanIntent(stored.get(PENDING_PLAN_INTENT_KEY), now);
  };

  it("keeps the answer through sign-up: signed out, then signed in", () => {
    expect(storedAnswerAfter(null, "user-sam")).toEqual(forLinda);
  });

  it("keeps the answer when the app starts, signed in or not", () => {
    expect(storedAnswerAfter(undefined, null)).toEqual(forLinda);
    expect(storedAnswerAfter(undefined, "user-sam")).toEqual(forLinda);
  });

  it("keeps the answer while the same user stays signed in, or nobody is", () => {
    expect(storedAnswerAfter("user-sam", "user-sam")).toEqual(forLinda);
    expect(storedAnswerAfter(null, null)).toEqual(forLinda);
  });

  it("drops the answer when the signed-in user goes away", () => {
    expect(storedAnswerAfter("user-sam", null)).toBeNull();
  });

  it("drops the answer when another user takes the signed-in user's place", () => {
    expect(storedAnswerAfter("user-sam", "user-pat")).toBeNull();
  });

  it("can't reach the next account: gone before that account signs in", () => {
    // Sam's first plan failed, so the answer stayed. Sam's session ends,
    // then Pat signs in on the same device.
    const stored = new Map<string, string>([
      [PENDING_PLAN_INTENT_KEY, serializePlanIntent(forLinda, now)],
    ]);
    const storage = { remove: (key: string) => stored.delete(key) };
    const userIdsSeen = ["user-sam", null, "user-pat"] as const;
    let previousUserId: string | null | undefined = undefined;
    for (const currentUserId of userIdsSeen) {
      dropStoredPlanIntentOnUserChange(
        storage,
        signedInUserChange(previousUserId, currentUserId),
      );
      previousUserId = currentUserId;
    }
    expect(stored.has(PENDING_PLAN_INTENT_KEY)).toBe(false);
  });

  it("reports whether it dropped the answer, and touches nothing else", () => {
    const stored = new Map<string, string>([
      [PENDING_PLAN_INTENT_KEY, "answer"],
      ["another_key", "kept"],
    ]);
    const storage = { remove: (key: string) => stored.delete(key) };
    expect(dropStoredPlanIntentOnUserChange(storage, "none")).toBe(false);
    expect(stored.size).toBe(2);
    expect(dropStoredPlanIntentOnUserChange(storage, "signed_out")).toBe(true);
    expect(dropStoredPlanIntentOnUserChange(storage, "switched")).toBe(true);
    expect([...stored.keys()]).toEqual(["another_key"]);
  });
});
