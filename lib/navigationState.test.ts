import { isShowingTabs, type NavigationStateLike } from "./navigationState";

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

describe("isShowingTabs", () => {
  it("is true on a tab", () => {
    expect(isShowingTabs(rootWithAppStack({ index: 0, routes: [tabs] }))).toBe(
      true,
    );
  });

  it("is false with a screen open over the tabs", () => {
    expect(
      isShowingTabs(
        rootWithAppStack({
          index: 1,
          routes: [tabs, { name: "plans/[planId]/index" }],
        }),
      ),
    ).toBe(false);
  });

  it("is false while the app stack is unmounted behind a loader", () => {
    expect(isShowingTabs(rootWithAppStack(undefined))).toBe(false);
  });

  it("is false while the welcome list stands in for the tab navigator", () => {
    expect(
      isShowingTabs(
        rootWithAppStack({ index: 0, routes: [{ name: "(tabs)" }] }),
      ),
    ).toBe(false);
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
              { name: "(app)", state: { index: 0, routes: [tabs] } },
              { name: "(modals)" },
            ],
          },
        },
      ],
    };
    expect(isShowingTabs(modalInFront)).toBe(false);
  });

  it("is false without a state", () => {
    expect(isShowingTabs(undefined)).toBe(false);
    expect(isShowingTabs({ routes: [] })).toBe(false);
  });
});
