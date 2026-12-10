import { activeDEKFor } from "./activeKey";
import { dekForSave, EncryptionNotReadyError } from "./saveKey";

/**
 * What a save does in each state the app can be in: the provider picks the
 * key with `activeDEKFor`, and every save asks `dekForSave` for it.
 */
describe("the key a save uses, by the plan on screen", () => {
  const ownKey = { type: "secret", usages: ["own"] } as unknown as CryptoKey;
  const sharedKey = {
    type: "secret",
    usages: ["shared"],
  } as unknown as CryptoKey;

  /** The key a save would encrypt with, or the refusal it throws. */
  const keyForSave = (state: Parameters<typeof activeDEKFor>[0]) =>
    dekForSave({ activeDEK: activeDEKFor(state) });

  describe("the user's own plan", () => {
    it("encrypts with the user's own key once it is loaded", () => {
      expect(
        keyForSave({
          isViewingSharedPlan: false,
          ownDEK: ownKey,
          sharedDEK: null,
        }),
      ).toBe(ownKey);
    });

    it("refuses a save in the first seconds after sign-up, before the key is set up", () => {
      expect(() =>
        keyForSave({
          isViewingSharedPlan: false,
          ownDEK: null,
          sharedDEK: null,
        }),
      ).toThrow(EncryptionNotReadyError);
    });

    it("ignores a shared plan's key left over from an earlier visit", () => {
      expect(() =>
        keyForSave({
          isViewingSharedPlan: false,
          ownDEK: null,
          sharedDEK: sharedKey,
        }),
      ).toThrow(EncryptionNotReadyError);
    });
  });

  describe("a plan shared with a trusted contact", () => {
    it("encrypts with the shared plan's key, not the contact's own", () => {
      expect(
        keyForSave({
          isViewingSharedPlan: true,
          ownDEK: ownKey,
          sharedDEK: sharedKey,
        }),
      ).toBe(sharedKey);
    });

    it("refuses a save from a contact who has no copy of the plan's key", () => {
      // Edit access and their own key loaded, but this plan's key is still
      // loading or was never given to them: both look the same to a save.
      // It must not go out unencrypted, nor under the contact's own key.
      expect(() =>
        keyForSave({
          isViewingSharedPlan: true,
          ownDEK: ownKey,
          sharedDEK: null,
        }),
      ).toThrow(EncryptionNotReadyError);
    });

    it("refuses a save from a contact with no key of their own either", () => {
      expect(() =>
        keyForSave({
          isViewingSharedPlan: true,
          ownDEK: null,
          sharedDEK: null,
        }),
      ).toThrow(EncryptionNotReadyError);
    });
  });

  it("tells the user to try again, in the words the app shows", () => {
    expect(() =>
      keyForSave({ isViewingSharedPlan: false, ownDEK: null, sharedDEK: null }),
    ).toThrow(
      "This plan is still getting ready. Please try again in a moment.",
    );
  });
});
