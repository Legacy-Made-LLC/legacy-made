import { hasScreenOverTabs, type NavigationStateLike } from "./navigationState";

/** Wrap the app stack's state the way Expo Router nests it. */
const rootWithAppStack = (
  appStack: NavigationStateLike | undefined,
): NavigationStateLike => ({
  index: 0,
  routes: [
    {
      name: "__root",
      state: { index: 0, routes: [{ name: "(app)", state: appStack }] },
    },
  ],
});

const tabs = {
  name: "(tabs)",
  state: { index: 1, routes: [{ name: "home" }, { name: "plans" }] },
};

describe("hasScreenOverTabs", () => {
  it("is false on a tab", () => {
    expect(
      hasScreenOverTabs(rootWithAppStack({ index: 0, routes: [tabs] })),
    ).toBe(false);
  });

  it("is true with a screen open over the tabs", () => {
    expect(
      hasScreenOverTabs(
        rootWithAppStack({
          index: 1,
          routes: [tabs, { name: "plans/[planId]/index" }],
        }),
      ),
    ).toBe(true);
  });

  it("is false before the app stack has a state of its own", () => {
    expect(hasScreenOverTabs(rootWithAppStack(undefined))).toBe(false);
  });

  it("is false when something other than the signed-in app is in front", () => {
    const modalInFront: NavigationStateLike = {
      index: 0,
      routes: [
        {
          name: "__root",
          state: {
            index: 1,
            routes: [
              {
                name: "(app)",
                state: { index: 1, routes: [tabs, { name: "plans/new" }] },
              },
              { name: "(modals)" },
            ],
          },
        },
      ],
    };
    expect(hasScreenOverTabs(modalInFront)).toBe(false);
  });

  it("is false without a state", () => {
    expect(hasScreenOverTabs(undefined)).toBe(false);
    expect(hasScreenOverTabs({ routes: [] })).toBe(false);
  });
});
