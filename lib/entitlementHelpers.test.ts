import { ApiClientError } from "@/api/errors";

import { isQuotaExceededFor, isStorageQuotaError } from "./entitlementHelpers";

/** A 403 shaped like the API's EntitlementException body. */
const quotaError = (feature: string) =>
  new ApiClientError("Forbidden", 403, {
    statusCode: 403,
    message: "You have reached the maximum number of wishes for your plan",
    code: "QUOTA_EXCEEDED",
    details: { feature, tier: "free", limit: 3, current: 3 },
  } as never);

describe("isQuotaExceededFor", () => {
  it("matches the API's quota refusal for that feature only", () => {
    expect(isQuotaExceededFor(quotaError("wishes"), "wishes")).toBe(true);
    expect(isQuotaExceededFor(quotaError("wishes"), "legacy_messages")).toBe(
      false,
    );
    expect(
      isQuotaExceededFor(quotaError("trusted_contacts"), "trusted_contacts"),
    ).toBe(true);
  });

  it("ignores other errors", () => {
    expect(isQuotaExceededFor(new Error("boom"), "wishes")).toBe(false);
    expect(
      isQuotaExceededFor(new ApiClientError("Not found", 404), "wishes"),
    ).toBe(false);
    expect(
      isQuotaExceededFor(
        new ApiClientError("Forbidden", 403, {
          statusCode: 403,
          message: "locked",
          code: "FEATURE_LOCKED",
          details: { feature: "wishes" },
        } as never),
        "wishes",
      ),
    ).toBe(false);
  });

  it("still recognizes storage quota errors", () => {
    expect(isStorageQuotaError(quotaError("storage_mb"))).toBe(true);
  });
});
