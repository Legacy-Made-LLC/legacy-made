/**
 * A one-time request to start receiving on the device-linking screen.
 *
 * Starting to receive registers a device key, so it must follow something
 * the person did in the app. The linking screen can also be opened by a
 * link from outside the app (`/settings/device-linking?mode=receive`), and
 * route params look the same either way. A screen inside the app asks for
 * the start here before it navigates; the linking screen takes the request
 * when it opens. Opened any other way, it waits for a tap.
 *
 * - Kept in memory only: it never outlives the app process.
 * - Good for a few seconds: a request whose screen never opened (the person
 *   was signed out in the same moment, say) can't start a later visit.
 */

/** How long a request stays good: enough to open the screen, no more. */
export const LINK_RECEIVE_START_WINDOW_MS = 5_000;

/** When the pending request was made (ms since epoch), or null for none. */
let requestedAt: number | null = null;

/**
 * Ask the linking screen to start receiving as soon as it opens.
 * @param now the current time in ms since epoch
 */
export function requestLinkReceiveStart(now: number = Date.now()): void {
  requestedAt = now;
}

/**
 * Take the pending request, if any. A request is good for one screen open,
 * and only within `LINK_RECEIVE_START_WINDOW_MS` of being made.
 *
 * @param now the current time in ms since epoch
 * @returns true when a screen in the app asked for the start just now
 */
export function takeLinkReceiveStart(now: number = Date.now()): boolean {
  const madeAt = requestedAt;
  requestedAt = null;
  if (madeAt === null) return false;
  const age = now - madeAt;
  return age >= 0 && age <= LINK_RECEIVE_START_WINDOW_MS;
}
