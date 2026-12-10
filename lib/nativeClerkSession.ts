/**
 * Clearing a session that Clerk's native SDK keeps after the app lost it.
 *
 * @clerk/expo runs a native Clerk SDK next to the JavaScript one, and each
 * keeps its own copy of the session.
 *
 * - When a session is ended from outside the device (another device reports
 *   this one lost, or the session is revoked in Clerk), the JavaScript side
 *   signs out. The native SDK keeps the ended session.
 * - Finishing the next sign-in mounts the root layout again. @clerk/expo's
 *   provider then makes the native SDK's session the active one. The ended
 *   session no longer exists, so the new sign-in is cleared: the person
 *   lands back on the welcome screen, and a second try says "You're already
 *   signed in", until they restart the app.
 * - Signing the native SDK out of that session leaves nothing stale to
 *   apply.
 *
 * Seen on Android with @clerk/expo 3.1.5 (Dec 2026); iOS was not checked.
 * Check again after a major upgrade of @clerk/expo: this can go once its
 * provider ignores a session that is no longer active.
 */

/** The calls used from @clerk/expo's native module (registered as `ClerkExpo`). */
export interface NativeClerkSessionApi {
  /** The native SDK's session; either field can carry its id. */
  getSession(): Promise<{
    sessionId?: string | null;
    session?: { id?: string | null } | null;
  } | null>;
  /** Signs the native SDK out of the session it holds. */
  signOut(): Promise<void>;
}

/**
 * - `cleared`: the native SDK still held the ended session and was signed out.
 * - `nothing_to_clear`: it holds no session, or a different one (left alone).
 * - `not_ready`: the native SDK isn't configured yet, so it holds nothing
 *   from this run of the app.
 * - `unavailable`: there is no native module (web, or a build without it).
 */
export type NativeSessionCleanupResult =
  "cleared" | "nothing_to_clear" | "not_ready" | "unavailable";

/** The native module's rejection code for a call before `configure()`. */
const NOT_INITIALIZED_CODE = "E_NOT_INITIALIZED";

/**
 * Sign Clerk's native SDK out if it still holds a session the app has lost.
 *
 * Only that session is cleared. A different session in the native SDK may
 * be a live one, and signing it out would end it.
 *
 * @param nativeClerk the native module, or null when the build has none
 * @param endedSessionId the id of the session the app was signed out of
 * @returns what was done
 * @throws when reading the native session or signing it out fails
 */
export async function clearEndedNativeSession(
  nativeClerk: NativeClerkSessionApi | null,
  endedSessionId: string,
): Promise<NativeSessionCleanupResult> {
  if (!nativeClerk) {
    return "unavailable";
  }

  let heldSessionId: string | null;
  try {
    const held = await nativeClerk.getSession();
    heldSessionId = held?.sessionId ?? held?.session?.id ?? null;
  } catch (error) {
    if (hasCode(error, NOT_INITIALIZED_CODE)) {
      return "not_ready";
    }
    throw error;
  }

  if (heldSessionId !== endedSessionId) {
    return "nothing_to_clear";
  }

  await nativeClerk.signOut();
  return "cleared";
}

/** Whether a rejection from a native module carries the given code. */
function hasCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === code
  );
}
