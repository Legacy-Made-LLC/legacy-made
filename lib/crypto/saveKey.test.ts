import { dekForSave, EncryptionNotReadyError } from "./saveKey";

describe("dekForSave", () => {
  const key = { type: "secret" } as CryptoKey;

  it("returns the key of the plan on screen", () => {
    expect(dekForSave({ activeDEK: key })).toBe(key);
  });

  it("refuses a save while the plan's key isn't loaded", () => {
    expect(() => dekForSave({ activeDEK: null })).toThrow(
      EncryptionNotReadyError,
    );
  });

  it("returns null only where no crypto provider is mounted", () => {
    expect(dekForSave(null)).toBeNull();
  });
});
