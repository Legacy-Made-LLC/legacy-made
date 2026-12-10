import { ApiClientError } from "@/api/errors";

import {
  isAlreadyReportedLost,
  REPORT_LOST_CONFIRMATION,
  reportLostErrorMessage,
} from "./reportLost";

describe("the Report Lost confirmation", () => {
  // The request tells the API the person agreed to this, so the words
  // have to be there.
  it("says the other devices are signed out, keep their access, and sign in again", () => {
    const { message } = REPORT_LOST_CONFIRMATION;

    expect(message).toContain("Your other devices will be signed out too");
    expect(message).toContain("They keep their access");
    expect(message).toContain("sign in again");
  });

  it("says what happens to the lost device and to this one", () => {
    const { message } = REPORT_LOST_CONFIRMATION;

    expect(message).toContain("That device will be signed out");
    expect(message).toContain("This device stays signed in");
  });
});

describe("reportLostErrorMessage", () => {
  it("says nothing was reported when the other devices couldn't be signed out", () => {
    const message = reportLostErrorMessage(
      new ApiClientError("Service Unavailable", 503),
    );

    expect(message).toContain("hasn’t been reported lost yet");
    expect(message).toContain("Some of them may already be signed out");
    expect(message).toContain("try again");
  });

  it("says to sign in when this device's own session has ended", () => {
    expect(
      reportLostErrorMessage(new ApiClientError("Unauthorized", 401)),
    ).toContain("Sign in and try again");
  });

  it("says so when the device was already reported", () => {
    expect(
      reportLostErrorMessage(
        new ApiClientError("Key is already deactivated", 409),
      ),
    ).toBe("This device has already been reported lost.");
  });

  it("asks for a pause after too many tries", () => {
    expect(
      reportLostErrorMessage(new ApiClientError("Too Many Requests", 429)),
    ).toContain("wait a minute");
  });

  it.each([
    ["another API error", new ApiClientError("Bad Request", 400)],
    // What the API client throws when the request never got an answer.
    ["a timeout", new ApiClientError("Request timeout", 408)],
    ["a network failure", new ApiClientError("Network request failed", 0)],
    ["something that isn't an error", "nope"],
  ])("falls back to a plain retry message for %s", (_name, error) => {
    expect(reportLostErrorMessage(error)).toBe(
      "We couldn’t report this device lost. Please try again.",
    );
  });

  it("never shows the API's own wording", () => {
    const message = reportLostErrorMessage(
      new ApiClientError(
        "Could not finish signing the other devices out. The device's key is still active.",
        503,
      ),
    );

    expect(message).not.toContain("key");
  });
});

describe("isAlreadyReportedLost", () => {
  it("is true when the API says the device was already reported", () => {
    expect(
      isAlreadyReportedLost(
        new ApiClientError("Key is already deactivated", 409),
      ),
    ).toBe(true);
  });

  it.each([
    ["another API error", new ApiClientError("Service Unavailable", 503)],
    ["a timeout", new ApiClientError("Request timeout", 408)],
    ["something that isn't an error", "nope"],
  ])("is false for %s", (_name, error) => {
    expect(isAlreadyReportedLost(error)).toBe(false);
  });
});
