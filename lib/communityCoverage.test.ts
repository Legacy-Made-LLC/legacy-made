import { coverageMenu } from "./communityCoverage";

const base = {
  tier: "family" as const,
  providedBy: undefined,
  hasStoreSubscription: false,
  isStoreDisabled: false,
};
const covered = { ...base, providedBy: { name: "Maple Court", endsAt: null } };
const ending = {
  ...base,
  providedBy: { name: "Maple Court", endsAt: "2027-06-01T00:00:00.000Z" },
};

describe("coverageMenu", () => {
  it("changes nothing for someone no community covers", () => {
    expect(coverageMenu({ ...base, tier: "free" })).toMatchObject({
      provider: null,
      showManage: false,
      offer: "upgrade",
    });
    expect(coverageMenu(base)).toMatchObject({ showManage: true, offer: null });
    expect(coverageMenu({ ...base, tier: "lifetime" }).showManage).toBe(false);
    expect(coverageMenu({ ...base, isStoreDisabled: true }).showManage).toBe(
      false,
    );
  });

  it("names the community, and has nothing to manage or sell", () => {
    expect(coverageMenu(covered)).toEqual({
      provider: "Maple Court",
      endsAt: null,
      showManage: false,
      showOwnSubscriptionNote: false,
      offer: null,
    });
  });

  it("lets someone who also pays for themselves find and stop that", () => {
    expect(
      coverageMenu({ ...covered, hasStoreSubscription: true }),
    ).toMatchObject({ showManage: true, showOwnSubscriptionNote: true });
  });

  it("says when access ends, and offers a way to keep it", () => {
    expect(coverageMenu(ending)).toMatchObject({
      endsAt: "2027-06-01T00:00:00.000Z",
      offer: "keep_access",
    });
  });

  it("doesn't tell someone to cancel the plan that will replace it", () => {
    expect(
      coverageMenu({ ...ending, hasStoreSubscription: true }),
    ).toMatchObject({
      showManage: true,
      showOwnSubscriptionNote: false,
      offer: null,
    });
  });
});
