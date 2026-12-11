import type { QuotaFeature, QuotaInfo } from "@/api/types";

import {
  canAddPlan,
  DEFAULT_ENTITLEMENTS,
  formatStorageMB,
  formatStorageUsage,
  hasQuotaRoom,
  hasStorageRoom,
  isNearQuota,
  plansIncluded,
  remainingQuota,
} from "./quota";

const quota = (
  limit: number,
  current: number,
  feature: QuotaFeature = "wishes",
): QuotaInfo => ({
  feature,
  displayName: feature,
  limit,
  current,
  unlimited: limit === -1,
});

describe("DEFAULT_ENTITLEMENTS", () => {
  const limitOf = (feature: QuotaFeature) =>
    DEFAULT_ENTITLEMENTS.quotas.find((q) => q.feature === feature)?.limit;

  it("matches the Free tier so nothing looks locked while loading", () => {
    expect(DEFAULT_ENTITLEMENTS.pillars).toEqual([
      "important_info",
      "wishes",
      "messages",
      "family_access",
    ]);
    expect(DEFAULT_ENTITLEMENTS.viewOnlyPillars).toEqual([]);
    expect(limitOf("entries")).toBe(5);
    expect(limitOf("wishes")).toBe(3);
    expect(limitOf("legacy_messages")).toBe(2);
    expect(limitOf("trusted_contacts")).toBe(1);
    expect(limitOf("storage_mb")).toBe(500);
  });

  it("lets a Free user upload by default", () => {
    const storage = DEFAULT_ENTITLEMENTS.quotas.find(
      (q) => q.feature === "storage_mb",
    );
    expect(hasStorageRoom(storage)).toBe(true);
  });
});

describe("hasQuotaRoom", () => {
  it("allows below the limit and stops at it", () => {
    expect(hasQuotaRoom(quota(3, 2))).toBe(true);
    expect(hasQuotaRoom(quota(3, 3))).toBe(false);
  });

  it("always allows unlimited quotas", () => {
    expect(hasQuotaRoom(quota(-1, 500))).toBe(true);
  });

  it("refuses an unknown quota", () => {
    expect(hasQuotaRoom(undefined)).toBe(false);
  });
});

describe("remainingQuota", () => {
  it("counts what's left, never below zero", () => {
    expect(remainingQuota(quota(3, 1))).toBe(2);
    expect(remainingQuota(quota(3, 5))).toBe(0);
    expect(remainingQuota(quota(-1, 9))).toBe(Infinity);
    expect(remainingQuota(undefined)).toBe(0);
  });
});

describe("isNearQuota", () => {
  it("flags 80% and up, and a zero limit", () => {
    expect(isNearQuota(quota(5, 3))).toBe(false);
    expect(isNearQuota(quota(5, 4))).toBe(true);
    expect(isNearQuota(quota(0, 0))).toBe(true);
    expect(isNearQuota(quota(-1, 100))).toBe(false);
  });
});

describe("hasStorageRoom", () => {
  it("blocks a zero limit and a full plan", () => {
    expect(hasStorageRoom(quota(0, 0, "storage_mb"))).toBe(false);
    expect(hasStorageRoom(quota(500, 500, "storage_mb"))).toBe(false);
    expect(hasStorageRoom(quota(500, 499, "storage_mb"))).toBe(true);
    expect(hasStorageRoom(quota(-1, 0, "storage_mb"))).toBe(true);
  });
});

describe("formatStorageMB", () => {
  it.each([
    [0, "0 MB"],
    [450.4, "450 MB"],
    [1023, "1023 MB"],
    [1024, "1 GB"],
    [1536, "1.5 GB"],
    [10240, "10 GB"],
    [10000, "9.8 GB"],
  ])("formats %d MB as %s", (mb, expected) => {
    expect(formatStorageMB(mb)).toBe(expected);
  });
});

describe("formatStorageUsage", () => {
  it("shows used and total in binary units", () => {
    expect(formatStorageUsage(quota(10240, 600, "storage_mb"))).toBe(
      "600 MB / 10 GB used",
    );
    expect(formatStorageUsage(quota(-1, 5, "storage_mb"))).toBe(
      "Unlimited storage",
    );
    expect(formatStorageUsage(quota(0, 0, "storage_mb"))).toBe(
      "No storage included",
    );
    expect(formatStorageUsage(undefined)).toBe("");
  });
});

describe("canAddPlan", () => {
  const extraPlans = (limit: number) => quota(limit, 0, "family_profiles");

  it("always allows an account's first plan", () => {
    expect(canAddPlan(0, extraPlans(0))).toBe(true);
    expect(canAddPlan(0, undefined)).toBe(true);
  });

  it("stops Free at one plan", () => {
    expect(canAddPlan(1, extraPlans(0))).toBe(false);
  });

  it("allows Individual three plans in total", () => {
    expect(canAddPlan(1, extraPlans(2))).toBe(true);
    expect(canAddPlan(2, extraPlans(2))).toBe(true);
    expect(canAddPlan(3, extraPlans(2))).toBe(false);
  });

  it("allows Family and Lifetime five plans in total", () => {
    expect(canAddPlan(4, extraPlans(4))).toBe(true);
    expect(canAddPlan(5, extraPlans(4))).toBe(false);
  });

  it("stays blocked after a downgrade leaves the account over its limit", () => {
    expect(canAddPlan(3, extraPlans(0))).toBe(false);
  });

  it("counts the plans the account owns, not the quota's own usage", () => {
    // Entitlements refetch a moment after a plan is created.
    const stale = quota(2, 0, "family_profiles");
    expect(canAddPlan(3, stale)).toBe(false);
  });

  it("treats an unknown quota as full and an unlimited one as open", () => {
    expect(canAddPlan(1, undefined)).toBe(false);
    expect(canAddPlan(9, extraPlans(-1))).toBe(true);
  });
});

describe("plansIncluded", () => {
  it("counts the first plan on top of the extra ones", () => {
    expect(plansIncluded(quota(0, 0, "family_profiles"))).toBe(1);
    expect(plansIncluded(quota(2, 1, "family_profiles"))).toBe(3);
    expect(plansIncluded(quota(4, 4, "family_profiles"))).toBe(5);
  });

  it("is null when unknown or unlimited", () => {
    expect(plansIncluded(undefined)).toBeNull();
    expect(plansIncluded(quota(-1, 0, "family_profiles"))).toBeNull();
  });
});
