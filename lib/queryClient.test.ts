import { ApiClientError } from "@/api/errors";
import { EncryptionNotReadyError } from "@/lib/crypto/saveKey";
import { PlanChangedError } from "@/lib/savePlan";
import { retryDelay, shouldRetryMutation } from "./queryClient";

jest.mock("@sentry/react-native", () => ({
  addBreadcrumb: jest.fn(),
  captureException: jest.fn(),
}));

describe("retrying a failed save", () => {
  describe("a save refused because the plan's key isn't loaded", () => {
    const notReady = new EncryptionNotReadyError();

    it("waits about ten seconds for the key, one try a second", () => {
      const retriesAllowed = Array.from({ length: 12 }, (_, failuresSoFar) =>
        shouldRetryMutation(failuresSoFar, notReady),
      );
      // Failures 1 to 10 are retried; the 11th ends the save.
      expect(retriesAllowed.filter(Boolean)).toHaveLength(10);
      expect(retriesAllowed.slice(10)).toEqual([false, false]);
      expect(retryDelay(0, notReady)).toBe(1_000);
      expect(retryDelay(9, notReady)).toBe(1_000);
    });

    it("isn't mistaken for a plan limit, which is never retried", () => {
      expect(notReady.message).not.toMatch(/quota|limit/i);
      expect((notReady as { code?: unknown }).code).toBeUndefined();
    });
  });

  it("never retries a save refused because the user switched plans", () => {
    const planChanged = new PlanChangedError("own-plan");
    expect(shouldRetryMutation(0, planChanged)).toBe(false);
    expect(shouldRetryMutation(1, planChanged)).toBe(false);
  });

  describe("any other failure", () => {
    it("is retried once", () => {
      const networkError = new Error("Network request failed");
      expect(shouldRetryMutation(0, networkError)).toBe(true);
      expect(shouldRetryMutation(1, networkError)).toBe(false);
    });

    it("is not retried when the server refused it as unauthorized", () => {
      const refused = new ApiClientError("Forbidden", 403, {
        statusCode: 403,
        message: "Forbidden",
      });
      expect(shouldRetryMutation(0, refused)).toBe(false);
    });
  });
});
