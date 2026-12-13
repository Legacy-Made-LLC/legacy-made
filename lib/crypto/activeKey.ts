/**
 * Which key the app encrypts and decrypts with for the plan on screen.
 */

/** What the choice of key depends on. */
export interface ActiveKeyState {
  /** True while a plan shared with the user is open, not their own. */
  isViewingSharedPlan: boolean;
  /** The user's own plan key. Null until it is set up and loaded. */
  ownDEK: CryptoKey | null;
  /**
   * The key of the shared plan on screen. Null while it loads, and when the
   * user was never given a copy of it.
   */
  sharedDEK: CryptoKey | null;
}

/**
 * The key for the plan on screen.
 *
 * @param state - Which plan is open, and the keys loaded so far.
 * @returns The shared plan's key while a shared plan is open, otherwise the
 *   user's own key. Null when that key isn't loaded.
 *   - A shared plan never falls back to the user's own key: its owner could
 *     not read anything saved with it.
 */
export function activeDEKFor(state: ActiveKeyState): CryptoKey | null {
  return state.isViewingSharedPlan ? state.sharedDEK : state.ownDEK;
}
