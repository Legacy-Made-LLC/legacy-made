/**
 * The key a save encrypts with, and the refusal when there isn't one.
 *
 * Everything a user writes is encrypted on the device before it is sent. A
 * save that runs while the plan's key is still loading (just after switching
 * plans, or while a new plan's key is being set up) must wait for the key,
 * never send the content unencrypted.
 */

/** Thrown by a save that ran before the plan's key was loaded. */
export class EncryptionNotReadyError extends Error {
  constructor() {
    super("This plan is still getting ready. Please try again in a moment.");
    this.name = "EncryptionNotReadyError";
  }
}

/**
 * The key a save must encrypt with.
 *
 * @param crypto - The crypto context, or null where no provider is mounted
 *   (isolated component tests; the app always mounts one).
 * @returns The key of the plan on screen. Null only when there is no crypto
 *   provider at all.
 * @throws EncryptionNotReadyError when a provider is mounted but the plan's
 *   key isn't loaded.
 */
export function dekForSave(
  crypto: { activeDEK: CryptoKey | null } | null,
): CryptoKey | null {
  if (!crypto) return null;
  if (!crypto.activeDEK) throw new EncryptionNotReadyError();
  return crypto.activeDEK;
}
