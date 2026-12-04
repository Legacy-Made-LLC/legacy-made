import { nextQuotaBlock } from "./quotaDraft";

describe("nextQuotaBlock", () => {
  it("stays idle when nothing was blocked", () => {
    expect(nextQuotaBlock("none", true)).toEqual({
      phase: "none",
      resave: false,
    });
    expect(nextQuotaBlock("none", false)).toEqual({
      phase: "none",
      resave: false,
    });
  });

  it("waits for entitlements to catch up before trusting 'allowed'", () => {
    // Stale counts still say allowed right after the refusal: don't resave.
    expect(nextQuotaBlock("blocked", true)).toEqual({
      phase: "blocked",
      resave: false,
    });
    expect(nextQuotaBlock("blocked", false)).toEqual({
      phase: "denied",
      resave: false,
    });
  });

  it("saves the draft again once the user can create", () => {
    expect(nextQuotaBlock("denied", false)).toEqual({
      phase: "denied",
      resave: false,
    });
    expect(nextQuotaBlock("denied", true)).toEqual({
      phase: "none",
      resave: true,
    });
  });
});
