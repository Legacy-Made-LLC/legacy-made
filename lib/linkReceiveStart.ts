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
 * Kept in memory only: it never outlives the app process.
 */

let startRequested = false;

/** Ask the linking screen to start receiving as soon as it opens. */
export function requestLinkReceiveStart(): void {
  startRequested = true;
}

/**
 * Take the pending request, if any. A request is good for one screen open.
 * @returns true when a screen in the app asked for the start
 */
export function takeLinkReceiveStart(): boolean {
  const wasRequested = startRequested;
  startRequested = false;
  return wasRequested;
}
