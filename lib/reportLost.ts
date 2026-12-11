/**
 * What the My Devices screen says when a device is reported lost.
 *
 * Reporting a device lost removes its access to the account's plans. The
 * API can also sign the account's other devices out, the lost one included,
 * and does so only when the request says the person agreed
 * (`signOutOtherDevices`). The confirmation here is what they agree to, so
 * its wording and that flag belong together.
 */

import { ApiClientError } from "@/api/errors";

/** The question asked before a device is reported lost. */
export interface ReportLostConfirmation {
  title: string;
  message: string;
  /** Label of the button that reports the device lost */
  confirmLabel: string;
}

/**
 * The confirmation shown before a device is reported lost. Whoever confirms
 * it has been told that their other devices are signed out, which is what
 * lets the request carry `signOutOtherDevices: true`.
 */
export const REPORT_LOST_CONFIRMATION: ReportLostConfirmation = {
  title: "Report this device lost?",
  message:
    "That device will be signed out, and it will lose its access to your plans and to plans shared with you. If you get it back, it has to be set up again for full access.\n\n" +
    "Your other devices will be signed out too. They keep their access and only need to sign in again. This device stays signed in.",
  confirmLabel: "Report Lost",
};

const SESSION_ENDED_STATUS = 401;
const ALREADY_REPORTED_STATUS = 409;
const TOO_MANY_REQUESTS_STATUS = 429;
const COULD_NOT_SIGN_OUT_STATUS = 503;

/**
 * Whether the API refused a report because the device was already reported
 * lost. That happens when an earlier try went through and its answer never
 * arrived, so it is not a failure to log.
 *
 * @param error what the request was rejected with
 * @returns true when there is nothing left to report
 */
export function isAlreadyReportedLost(error: unknown): boolean {
  return (
    error instanceof ApiClientError &&
    error.statusCode === ALREADY_REPORTED_STATUS
  );
}

/**
 * What to tell the person when reporting a device lost failed.
 *
 * @param error what the request was rejected with
 * @returns one or two plain sentences, safe to show as they are
 */
export function reportLostErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    switch (error.statusCode) {
      case COULD_NOT_SIGN_OUT_STATUS:
        // The API ends the other sessions first and leaves the device's
        // key alone when that fails, so trying again is safe. Some of the
        // sessions may have ended before it failed.
        return "We couldn’t finish signing your other devices out, so the device hasn’t been reported lost yet. Some of them may already be signed out. Please try again.";
      case ALREADY_REPORTED_STATUS:
        return "This device has already been reported lost.";
      case SESSION_ENDED_STATUS:
        return "This device has been signed out, so it can’t report another device lost. Sign in and try again.";
      case TOO_MANY_REQUESTS_STATUS:
        return "You’ve tried this several times in a short while. Please wait a minute and try again.";
    }
  }
  return "We couldn’t report this device lost. Please try again.";
}
