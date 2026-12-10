import {
  buildPendingContact,
  canSavePendingContact,
  clearPendingContact,
  getHeldPendingContact,
  getNewAccountUserId,
  holdPendingContact,
  pendingContactFor,
  subscribeToPendingContact,
} from "./pendingContact";

const answers = {
  contactFirstName: " Margaret ",
  contactLastName: "Example",
  contactRelationship: "Sibling",
  contactPhone: "",
  contactEmail: " margaret@example.com ",
};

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

describe("buildPendingContact", () => {
  it("trims the answers and leaves out empty optional fields", () => {
    expect(buildPendingContact(answers)).toEqual(contact);
  });

  it("returns null when the contact step was skipped", () => {
    expect(
      buildPendingContact({
        contactFirstName: "",
        contactLastName: "",
        contactRelationship: "",
        contactPhone: "",
        contactEmail: "",
      }),
    ).toBeNull();
  });

  it("needs both a first and a last name", () => {
    expect(
      buildPendingContact({ ...answers, contactLastName: "  " }),
    ).toBeNull();
    expect(
      buildPendingContact({ ...answers, contactFirstName: "" }),
    ).toBeNull();
  });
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

describe("canSavePendingContact", () => {
  const ready = {
    hasPlan: true,
    isViewingSharedPlan: false,
    isPlanKeyReady: true,
  };

  it("allows the save once the own plan and its key are ready", () => {
    expect(canSavePendingContact(ready)).toBe(true);
  });

  it("waits for the plan", () => {
    expect(canSavePendingContact({ ...ready, hasPlan: false })).toBe(false);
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
