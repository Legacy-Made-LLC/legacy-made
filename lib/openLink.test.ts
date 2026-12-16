import { resolveOpenLink } from "./openLink";

describe("resolveOpenLink", () => {
  it.each([
    ["home", "/home"],
    ["backup-contacts", "/vault/contacts/backup"],
    ["information", "/information"],
    ["family", "/family"],
    ["upgrade", "/paywall"],
  ])("maps https and custom-scheme links to %s", (destination, route) => {
    expect(
      resolveOpenLink(`https://app.mylegacymade.com/open/${destination}`),
    ).toBe(route);
    expect(resolveOpenLink(`legacymade://open/${destination}`)).toBe(route);
  });

  it("drops the campaign query string", () => {
    expect(
      resolveOpenLink("https://app.mylegacymade.com/open/family?c=welcome-5"),
    ).toBe("/family");
    expect(resolveOpenLink("legacymade://open/upgrade?c=welcome-6")).toBe(
      "/paywall",
    );
  });

  it.each([
    "https://app.mylegacymade.com/open/not-a-destination",
    "https://app.mylegacymade.com/open",
    "https://app.mylegacymade.com/open/",
    "legacymade://open",
    "legacymade://open/constructor",
  ])("sends %s to Home", (url) => {
    expect(resolveOpenLink(url)).toBe("/home");
  });

  it("accepts a trailing slash, the triple-slash form and a bare path", () => {
    expect(resolveOpenLink("https://app.mylegacymade.com/open/family/")).toBe(
      "/family",
    );
    expect(resolveOpenLink("legacymade:///open/family")).toBe("/family");
    expect(resolveOpenLink("/open/family")).toBe("/family");
  });

  it.each([
    "https://app.mylegacymade.com/invitations/abc123",
    "legacymade://invitations/abc123",
    "https://app.mylegacymade.com/opener/family",
    "legacymade://openfamily",
    "legacymade:///",
    "legacymade://",
    "/vault/contacts/backup?isNew=1",
    "exp+legacy-made://expo-development-client/?url=http%3A%2F%2F192.168.1.2%3A8081",
  ])("passes %s through unchanged", (url) => {
    expect(resolveOpenLink(url)).toBe(url);
  });
});
