import type { PlanIntent } from "@/data/OnboardingContext";

import {
  claimStoredPlanIntent,
  dropStoredPlanIntentClaimedBy,
  dropStoredPlanIntentOnUserChange,
  isPlanIntentUsableBy,
  parseStoredPlanIntent,
  PENDING_PLAN_INTENT_KEY,
  PLAN_INTENT_MAX_AGE_MS,
  planDetailsForIntent,
  planIntentAtSignUp,
  readStoredPlanIntent,
  serializePlanIntent,
  syncStoredPlanIntentWithUser,
  takesContactAlong,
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

/** Device storage as the plan intent rules use it, kept in a Map. */
const fakeStorage = (initial: Record<string, string> = {}) => {
  const stored = new Map<string, string>(Object.entries(initial));
  return {
    stored,
    getString: (key: string) => stored.get(key),
    set: (key: string, value: string) => {
      stored.set(key, value);
    },
    remove: (key: string) => stored.delete(key),
  };
};

describe("whose stored plan intent it is", () => {
  const savedAt = Date.parse("2026-12-09T12:00:00.000Z");
  const forLinda: PlanIntent = {
    planningFor: "other",
    forName: "Linda",
    forRelationship: "mother",
  };

  it("stores an unclaimed answer without a user id, as before answers had one", () => {
    expect(JSON.parse(serializePlanIntent(forLinda, savedAt))).toEqual({
      intent: forLinda,
      savedAt,
    });
    expect(JSON.parse(serializePlanIntent(forLinda, savedAt, null))).toEqual({
      intent: forLinda,
      savedAt,
    });
  });

  it("reads an answer stored without a user id as unclaimed", () => {
    const raw = JSON.stringify({ intent: forLinda, savedAt });
    expect(readStoredPlanIntent(raw, savedAt + 1000)).toEqual({
      intent: forLinda,
      savedAt,
      userId: null,
    });
  });

  it("reads back who claimed an answer", () => {
    const raw = serializePlanIntent(forLinda, savedAt, "user-sam");
    expect(readStoredPlanIntent(raw, savedAt + 1000)).toEqual({
      intent: forLinda,
      savedAt,
      userId: "user-sam",
    });
    expect(parseStoredPlanIntent(raw, savedAt + 1000)).toEqual(forLinda);
  });

  it("ignores an answer whose user id is damaged, rather than treat it as unclaimed", () => {
    for (const userId of ["", 42, true, {}, ["user-sam"]]) {
      const raw = JSON.stringify({ intent: forLinda, savedAt, userId });
      expect(readStoredPlanIntent(raw, savedAt)).toBeNull();
    }
  });

  it("lets a signed-in user use an unclaimed answer or their own, and no one else's", () => {
    expect(isPlanIntentUsableBy(null, "user-sam")).toBe(true);
    expect(isPlanIntentUsableBy("user-sam", "user-sam")).toBe(true);
    expect(isPlanIntentUsableBy("user-sam", "user-pat")).toBe(false);
  });

  it("lets nobody use an answer while signed out", () => {
    expect(isPlanIntentUsableBy(null, null)).toBe(false);
    expect(isPlanIntentUsableBy(null, undefined)).toBe(false);
    expect(isPlanIntentUsableBy("user-sam", null)).toBe(false);
  });

  describe("claimStoredPlanIntent", () => {
    it("writes the user's id on an unclaimed answer, keeping when it was given", () => {
      const storage = fakeStorage({
        [PENDING_PLAN_INTENT_KEY]: serializePlanIntent(forLinda, savedAt),
      });
      const tenMinutesLater = savedAt + 10 * 60 * 1000;
      expect(claimStoredPlanIntent(storage, "user-sam", tenMinutesLater)).toBe(
        "claimed",
      );
      expect(
        readStoredPlanIntent(
          storage.getString(PENDING_PLAN_INTENT_KEY),
          tenMinutesLater,
        ),
      ).toEqual({ intent: forLinda, savedAt, userId: "user-sam" });
    });

    it("doesn't extend the hour: a claimed answer still ends an hour after it was given", () => {
      const storage = fakeStorage({
        [PENDING_PLAN_INTENT_KEY]: serializePlanIntent(forLinda, savedAt),
      });
      claimStoredPlanIntent(storage, "user-sam", savedAt + 50 * 60 * 1000);
      const raw = storage.getString(PENDING_PLAN_INTENT_KEY);
      expect(
        readStoredPlanIntent(raw, savedAt + PLAN_INTENT_MAX_AGE_MS),
      ).not.toBeNull();
      expect(
        readStoredPlanIntent(raw, savedAt + PLAN_INTENT_MAX_AGE_MS + 1),
      ).toBeNull();
    });

    it("keeps the user's own answer as it is", () => {
      const raw = serializePlanIntent(forLinda, savedAt, "user-sam");
      const storage = fakeStorage({ [PENDING_PLAN_INTENT_KEY]: raw });
      expect(claimStoredPlanIntent(storage, "user-sam", savedAt + 1000)).toBe(
        "kept",
      );
      expect(storage.getString(PENDING_PLAN_INTENT_KEY)).toBe(raw);
    });

    it("removes an answer another user claimed", () => {
      const storage = fakeStorage({
        [PENDING_PLAN_INTENT_KEY]: serializePlanIntent(
          forLinda,
          savedAt,
          "user-sam",
        ),
        another_key: "kept",
      });
      expect(claimStoredPlanIntent(storage, "user-pat", savedAt + 1000)).toBe(
        "removed",
      );
      expect([...storage.stored.keys()]).toEqual(["another_key"]);
    });

    it("has nothing to claim when nothing usable is stored", () => {
      expect(claimStoredPlanIntent(fakeStorage(), "user-sam", savedAt)).toBe(
        "none",
      );
      const expired = fakeStorage({
        [PENDING_PLAN_INTENT_KEY]: serializePlanIntent(forLinda, savedAt),
      });
      expect(
        claimStoredPlanIntent(
          expired,
          "user-sam",
          savedAt + PLAN_INTENT_MAX_AGE_MS + 1,
        ),
      ).toBe("none");
    });
  });

  describe("dropStoredPlanIntentClaimedBy", () => {
    it("removes the answer of the user who signed out", () => {
      const storage = fakeStorage({
        [PENDING_PLAN_INTENT_KEY]: serializePlanIntent(
          forLinda,
          savedAt,
          "user-sam",
        ),
      });
      expect(dropStoredPlanIntentClaimedBy(storage, "user-sam", savedAt)).toBe(
        true,
      );
      expect(storage.stored.size).toBe(0);
    });

    it("leaves the next person's answer, which nobody has claimed yet", () => {
      // Sam's sign-out is still waiting on the server when the next person
      // reaches account creation and their answer is stored.
      const raw = serializePlanIntent({ planningFor: "self" }, savedAt);
      const storage = fakeStorage({ [PENDING_PLAN_INTENT_KEY]: raw });
      expect(dropStoredPlanIntentClaimedBy(storage, "user-sam", savedAt)).toBe(
        false,
      );
      expect(storage.getString(PENDING_PLAN_INTENT_KEY)).toBe(raw);
    });

    it("leaves an answer another user claimed", () => {
      const raw = serializePlanIntent(forLinda, savedAt, "user-pat");
      const storage = fakeStorage({ [PENDING_PLAN_INTENT_KEY]: raw });
      expect(dropStoredPlanIntentClaimedBy(storage, "user-sam", savedAt)).toBe(
        false,
      );
      expect(storage.getString(PENDING_PLAN_INTENT_KEY)).toBe(raw);
    });
  });

  describe("across sign-ups, restarts and accounts", () => {
    /**
     * One run of the app: apply each reading of the signed-in user to the
     * stored answer, the way SignedInUserCacheReset does. A run starts
     * before auth has loaded, so nothing is known about who was signed in
     * when the app last closed.
     * @param storage device storage, which outlives the run
     * @param userIdsSeen the signed-in user at each reading, null for nobody
     * @param now the time of the run, in milliseconds since the epoch
     * @returns what became of the stored answer at each reading
     */
    const runApp = (
      storage: ReturnType<typeof fakeStorage>,
      userIdsSeen: (string | null)[],
      now: number,
    ) => {
      let previousUserId: string | null | undefined = undefined;
      return userIdsSeen.map((currentUserId) => {
        const outcome = syncStoredPlanIntentWithUser(
          storage,
          signedInUserChange(previousUserId, currentUserId),
          currentUserId,
          now,
        );
        previousUserId = currentUserId;
        return outcome;
      });
    };

    /**
     * The plan the signed-in user would get from the stored answer: what
     * OnboardingProvider reads and useFirstPlanSetup then uses.
     * @param storage device storage holding the answer
     * @param userId the signed-in user's id
     * @param now the current time, in milliseconds since the epoch
     */
    const planFor = (
      storage: ReturnType<typeof fakeStorage>,
      userId: string,
      now: number,
    ) => {
      const stored = readStoredPlanIntent(
        storage.getString(PENDING_PLAN_INTENT_KEY),
        now,
      );
      if (!stored || !isPlanIntentUsableBy(stored.userId, userId)) return null;
      return planDetailsForIntent(stored.intent);
    };

    const lindasPlan = {
      planType: "dependent",
      forName: "Linda",
      forRelationship: "mother",
    };
    const minutes = (count: number) => count * 60 * 1000;

    /** Storage holding the answer a signed-out person just gave. */
    const storageWithNewAnswer = () =>
      fakeStorage({
        [PENDING_PLAN_INTENT_KEY]: serializePlanIntent(forLinda, savedAt),
      });

    it("a new user who signs up right after answering gets their plan", () => {
      const storage = storageWithNewAnswer();
      // Signed out while answering, then the session starts.
      expect(runApp(storage, [null, "user-sam"], savedAt + minutes(2))).toEqual(
        ["none", "claimed"],
      );
      expect(planFor(storage, "user-sam", savedAt + minutes(2))).toEqual(
        lindasPlan,
      );
    });

    it("a new user keeps their answer through a restart before signing up", () => {
      const storage = storageWithNewAnswer();
      // Run 1: answered, then the app closed before the account existed.
      runApp(storage, [null], savedAt + minutes(1));
      // Run 2: still signed out, then the sign-up completes.
      expect(runApp(storage, [null, "user-sam"], savedAt + minutes(5))).toEqual(
        ["none", "claimed"],
      );
      expect(planFor(storage, "user-sam", savedAt + minutes(5))).toEqual(
        lindasPlan,
      );
    });

    it("a new user keeps their answer through a restart after signing up", () => {
      const storage = storageWithNewAnswer();
      // Run 1: signed up; the plan couldn't be created, so the answer stays.
      runApp(storage, [null, "user-sam"], savedAt + minutes(2));
      // Run 2: the app opens signed in. The retry asks for the same plan.
      expect(runApp(storage, ["user-sam"], savedAt + minutes(20))).toEqual([
        "kept",
      ]);
      expect(planFor(storage, "user-sam", savedAt + minutes(20))).toEqual(
        lindasPlan,
      );
    });

    it("an answer one account claimed never becomes a plan in the next account", () => {
      const storage = storageWithNewAnswer();
      // Run 1: Sam signs up; the plan couldn't be created; the app is
      // closed. Sam's session then ends somewhere else.
      runApp(storage, [null, "user-sam"], savedAt + minutes(2));

      // Run 2 starts. What the provider reads from storage as it mounts is
      // Sam's, so it asks for no plan for Pat even before it is removed.
      expect(planFor(storage, "user-pat", savedAt + minutes(30))).toBeNull();

      // The app opens with nobody signed in, so no change of user is seen.
      // Pat then signs in, within the hour: the stored answer is removed.
      expect(
        runApp(storage, [null, "user-pat"], savedAt + minutes(31)),
      ).toEqual(["none", "removed"]);
      expect(storage.stored.has(PENDING_PLAN_INTENT_KEY)).toBe(false);
      expect(planFor(storage, "user-pat", savedAt + minutes(31))).toBeNull();
    });

    it("is still there for the account that claimed it, when that account signs back in", () => {
      const storage = storageWithNewAnswer();
      runApp(storage, [null, "user-sam"], savedAt + minutes(2));
      // The app opens signed out, and Sam signs in again.
      expect(
        runApp(storage, [null, "user-sam"], savedAt + minutes(30)),
      ).toEqual(["none", "kept"]);
      expect(planFor(storage, "user-sam", savedAt + minutes(30))).toEqual(
        lindasPlan,
      );
    });

    it("still drops the answer when the user is seen to go away or be replaced", () => {
      const signedOut = storageWithNewAnswer();
      expect(
        runApp(signedOut, [null, "user-sam", null], savedAt + minutes(2)),
      ).toEqual(["none", "claimed", "dropped"]);
      expect(signedOut.stored.size).toBe(0);

      const switched = storageWithNewAnswer();
      expect(
        runApp(switched, ["user-sam", "user-pat"], savedAt + minutes(2)),
      ).toEqual(["claimed", "dropped"]);
      expect(switched.stored.size).toBe(0);
    });

    it("goes to the first account to sign in when the person who answered never got a session", () => {
      // Nobody else can have answered: an answer is only claimed by, and
      // then kept for, an account that had a session.
      const storage = storageWithNewAnswer();
      runApp(storage, [null], savedAt + minutes(1));
      expect(runApp(storage, [null, "user-pat"], savedAt + minutes(5))).toEqual(
        ["none", "claimed"],
      );
      expect(planFor(storage, "user-pat", savedAt + minutes(5))).toEqual(
        lindasPlan,
      );
    });
  });
});

describe("the plan answer when sign-up finishes", () => {
  const forMom: PlanIntent = {
    planningFor: "other",
    forName: "Linda",
    forRelationship: "mother",
  };

  it("brings back the answer put aside by tapping Sign in", () => {
    expect(planIntentAtSignUp(null, forMom)).toBe(forMom);
  });

  it("lets an invitation accepted since then win", () => {
    const invited: PlanIntent = { planningFor: "invited" };
    expect(planIntentAtSignUp(invited, forMom)).toBe(invited);
  });

  it("is nothing when no plan was asked for", () => {
    expect(planIntentAtSignUp(null, null)).toBeNull();
  });

  it("takes the contact along only when a plan was asked for", () => {
    expect(takesContactAlong(forMom)).toBe(true);
    expect(takesContactAlong({ planningFor: "self" })).toBe(true);
    expect(takesContactAlong({ planningFor: "invited" })).toBe(false);
    expect(takesContactAlong(null)).toBe(false);
  });
});
