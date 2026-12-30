import {
  MAX_SAVE_ATTEMPTS,
  canSavePendingContact,
  claimPendingContactSave,
  clearPendingContact,
  getHeldPendingContact,
  getNewAccountUserId,
  holdPendingContact,
  pendingContactFor,
  pendingContactPlanFor,
  setPendingContactPlan,
  settlePendingContactSave,
  subscribeToPendingContact,
} from "./pendingContact";

const contact = {
  firstName: "Margaret",
  lastName: "Example",
  relationship: "Sibling",
  phone: undefined,
  email: "margaret@example.com",
};

afterEach(() => {
  clearPendingContact();
});

describe("getNewAccountUserId", () => {
  it("returns the user id when the flow created the account", () => {
    expect(
      getNewAccountUserId({
        createdSessionId: "sess_new",
        signUp: { createdSessionId: "sess_new", createdUserId: "user_new" },
      }),
    ).toBe("user_new");
  });

  it("returns null when the flow signed in to an existing account", () => {
    expect(
      getNewAccountUserId({
        createdSessionId: "sess_existing",
        signUp: { createdSessionId: null, createdUserId: null },
      }),
    ).toBeNull();
  });

  it("ignores a sign-up attempt that belongs to another session", () => {
    expect(
      getNewAccountUserId({
        createdSessionId: "sess_existing",
        signUp: { createdSessionId: "sess_older", createdUserId: "user_older" },
      }),
    ).toBeNull();
  });

  it("returns null when the flow was canceled", () => {
    expect(getNewAccountUserId({ createdSessionId: null })).toBeNull();
    expect(
      getNewAccountUserId({
        createdSessionId: null,
        signUp: { createdSessionId: null, createdUserId: null },
      }),
    ).toBeNull();
  });
});

describe("the held contact", () => {
  it("is returned to the account it was typed for", () => {
    holdPendingContact(contact, "user_new");

    expect(pendingContactFor(getHeldPendingContact(), "user_new")).toEqual(
      contact,
    );
  });

  it("is not returned to another account, or when signed out", () => {
    holdPendingContact(contact, "user_new");
    const heldContact = getHeldPendingContact();

    expect(pendingContactFor(heldContact, "user_other")).toBeNull();
    expect(pendingContactFor(heldContact, null)).toBeNull();
    expect(pendingContactFor(heldContact, undefined)).toBeNull();
  });

  it("is gone once cleared", () => {
    holdPendingContact(contact, "user_new");
    clearPendingContact();

    expect(getHeldPendingContact()).toBeNull();
    expect(pendingContactFor(getHeldPendingContact(), "user_new")).toBeNull();
  });

  it("is replaced by a later contact", () => {
    holdPendingContact(contact, "user_first");
    holdPendingContact({ ...contact, firstName: "Later" }, "user_second");

    expect(pendingContactFor(getHeldPendingContact(), "user_first")).toBeNull();
    expect(
      pendingContactFor(getHeldPendingContact(), "user_second")?.firstName,
    ).toBe("Later");
  });

  it("tells subscribers when it changes, until they unsubscribe", () => {
    const listener = jest.fn();
    const unsubscribe = subscribeToPendingContact(listener);

    holdPendingContact(contact, "user_new");
    clearPendingContact();
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    holdPendingContact(contact, "user_new");
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("keeps the same snapshot between changes", () => {
    holdPendingContact(contact, "user_new");

    expect(getHeldPendingContact()).toBe(getHeldPendingContact());
  });
});

describe("saving the held contact", () => {
  /** Makes entry ids "entry-1", "entry-2", ... and counts how many. */
  const entryIds = () => {
    let made = 0;
    return jest.fn((): string => {
      made += 1;
      return `entry-${made}`;
    });
  };

  it("lets one save run at a time", () => {
    holdPendingContact(contact, "user_new");
    const newEntryId = entryIds();

    expect(claimPendingContactSave(contact, newEntryId)).toBe("entry-1");
    // A remounted screen asks again while the first save is still running.
    expect(claimPendingContactSave(contact, newEntryId)).toBeNull();
  });

  it("drops the contact once it is saved", () => {
    holdPendingContact(contact, "user_new");
    claimPendingContactSave(contact, entryIds());
    settlePendingContactSave(contact, true);

    expect(getHeldPendingContact()).toBeNull();
    expect(claimPendingContactSave(contact, entryIds())).toBeNull();
  });

  it("keeps the contact after a failed save and reuses the entry id", () => {
    holdPendingContact(contact, "user_new");
    const newEntryId = entryIds();

    const firstId = claimPendingContactSave(contact, newEntryId);
    settlePendingContactSave(contact, false);

    expect(pendingContactFor(getHeldPendingContact(), "user_new")).toEqual(
      contact,
    );
    expect(claimPendingContactSave(contact, newEntryId)).toBe(firstId);
    expect(newEntryId).toHaveBeenCalledTimes(1);
  });

  it("does not tell subscribers about a failed attempt", () => {
    holdPendingContact(contact, "user_new");
    const heldBefore = getHeldPendingContact();
    const listener = jest.fn();
    const unsubscribe = subscribeToPendingContact(listener);

    claimPendingContactSave(contact, entryIds());
    settlePendingContactSave(contact, false);
    unsubscribe();

    expect(listener).not.toHaveBeenCalled();
    expect(getHeldPendingContact()).toBe(heldBefore);
  });

  it("gives up after the attempt limit", () => {
    holdPendingContact(contact, "user_new");
    const newEntryId = entryIds();

    for (let attempt = 1; attempt <= MAX_SAVE_ATTEMPTS; attempt += 1) {
      expect(claimPendingContactSave(contact, newEntryId)).toBe("entry-1");
      settlePendingContactSave(contact, false);
    }

    expect(claimPendingContactSave(contact, newEntryId)).toBeNull();
  });

  it("refuses a contact that is not the one held", () => {
    expect(claimPendingContactSave(contact, entryIds())).toBeNull();

    holdPendingContact(contact, "user_new");
    expect(claimPendingContactSave({ ...contact }, entryIds())).toBeNull();
  });

  it("leaves a newer contact alone when an older save finishes", () => {
    const newerContact = { ...contact, firstName: "Newer" };
    holdPendingContact(contact, "user_first");
    claimPendingContactSave(contact, entryIds());

    // The first account signs out; another sign-up hands over its contact.
    clearPendingContact();
    holdPendingContact(newerContact, "user_second");
    settlePendingContactSave(contact, true);

    expect(pendingContactFor(getHeldPendingContact(), "user_second")).toEqual(
      newerContact,
    );
  });

  it("ignores a failed save for a contact that was cleared meanwhile", () => {
    holdPendingContact(contact, "user_new");
    const newEntryId = entryIds();
    claimPendingContactSave(contact, newEntryId);

    // Signed out while the save was running.
    clearPendingContact();
    settlePendingContactSave(contact, false);

    expect(getHeldPendingContact()).toBeNull();
    expect(claimPendingContactSave(contact, newEntryId)).toBeNull();
  });

  it("starts over for a contact handed over later", () => {
    holdPendingContact(contact, "user_first");
    const newEntryId = entryIds();
    claimPendingContactSave(contact, newEntryId);

    const laterContact = { ...contact, firstName: "Later" };
    holdPendingContact(laterContact, "user_second");

    expect(claimPendingContactSave(laterContact, newEntryId)).toBe("entry-2");
  });
});

describe("the plan a held contact goes on", () => {
  const planFor = (userId: string | null) =>
    pendingContactPlanFor(getHeldPendingContact(), userId);

  it("is remembered with the contact, for that account only", () => {
    holdPendingContact(contact, "user_new");
    expect(planFor("user_new")).toBeNull();

    setPendingContactPlan("user_new", "plan_mom");

    expect(planFor("user_new")).toBe("plan_mom");
    expect(planFor("user_other")).toBeNull();
    expect(planFor(null)).toBeNull();
  });

  it("ignores a plan made for another account", () => {
    holdPendingContact(contact, "user_new");
    setPendingContactPlan("user_other", "plan_other");
    expect(planFor("user_new")).toBeNull();
  });

  it("keeps a running save claimed, and is forgotten with the contact", () => {
    holdPendingContact(contact, "user_new");
    expect(claimPendingContactSave(contact, () => "entry_1")).toBe("entry_1");
    setPendingContactPlan("user_new", "plan_mom");
    expect(claimPendingContactSave(contact, () => "entry_2")).toBeNull();

    settlePendingContactSave(contact, true);
    expect(planFor("user_new")).toBeNull();
  });
});

describe("canSavePendingContact", () => {
  const ready = {
    planId: "plan_mom",
    onboardingPlanId: "plan_mom",
    isViewingSharedPlan: false,
    isPlanKeyReady: true,
  };

  it("allows the save once the own plan and its key are ready", () => {
    expect(canSavePendingContact(ready)).toBe(true);
  });

  it("waits for the plan", () => {
    expect(
      canSavePendingContact({ ...ready, planId: null, onboardingPlanId: null }),
    ).toBe(false);
  });

  it("saves only on the plan onboarding created", () => {
    expect(canSavePendingContact({ ...ready, planId: "plan_other" })).toBe(
      false,
    );
    expect(canSavePendingContact({ ...ready, onboardingPlanId: null })).toBe(
      false,
    );
  });

  it("waits for the encryption key, so nothing is sent unencrypted", () => {
    expect(canSavePendingContact({ ...ready, isPlanKeyReady: false })).toBe(
      false,
    );
  });

  it("does not save to a plan shared by someone else", () => {
    expect(canSavePendingContact({ ...ready, isViewingSharedPlan: true })).toBe(
      false,
    );
  });
});
