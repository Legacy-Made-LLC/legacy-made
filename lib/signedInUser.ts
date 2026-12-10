/**
 * Telling when the signed-in user has been replaced.
 *
 * Everything the app holds for one account (cached server data, answers
 * waiting from onboarding) has to go when that account is no longer the one
 * signed in, however the session ended: the sign-out button, a session
 * revoked from another device, or another account taking its place.
 */

/**
 * What happened to the signed-in user between two readings of the user id.
 * - "none": nobody was signed in before, or the same user still is.
 *   Signing in (no user, then a user) is "none": nothing of an earlier
 *   account is left to clear, and sign-up needs its pending answers.
 * - "signed_out": a user was signed in and now nobody is.
 * - "switched": a user was signed in and now a different user is.
 */
export type SignedInUserChange = "none" | "signed_out" | "switched";

/**
 * Compare the user id seen last with the one seen now.
 * @param previousUserId the id seen last: null for signed out, undefined
 *   before the first reading (auth hadn't loaded)
 * @param currentUserId the id now, or null when nobody is signed in
 */
export function signedInUserChange(
  previousUserId: string | null | undefined,
  currentUserId: string | null,
): SignedInUserChange {
  if (typeof previousUserId !== "string") return "none";
  if (previousUserId === currentUserId) return "none";
  return currentUserId === null ? "signed_out" : "switched";
}
