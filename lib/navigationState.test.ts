import {
  getOpenAppScreenActions,
  getShowTabActions,
  isShowingTabs,
  type NavigationStateLike,
} from "./navigationState";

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

// ── What to dispatch ────────────────────────────────────────────────────────

type RouteLike = NavigationStateLike["routes"][number];

const ROOT_STACK_KEY = "root-stack";
const APP_STACK_KEY = "app-stack";
const TABS_KEY = "tab-navigator";

/** A mounted stack with the last route in front. */
const stackOf = (key: string, routes: RouteLike[]): NavigationStateLike => ({
  key,
  index: routes.length - 1,
  routes,
});

/** The container's state around a mounted root stack. */
const containerWith = (...rootRoutes: RouteLike[]): NavigationStateLike => ({
  key: "container",
  index: 0,
  routes: [{ name: "__root", state: stackOf(ROOT_STACK_KEY, rootRoutes) }],
});

const mountedTabs: RouteLike = {
  name: "(tabs)",
  state: {
    key: TABS_KEY,
    index: 0,
    routes: [{ name: "home" }, { name: "plans" }],
  },
};
const planDetail: RouteLike = { name: "plans/[planId]/index" };
const entryForm: RouteLike = { name: "vault/[sectionId]/[taskId]/[entryId]" };

/** "(app)" with its stack mounted. */
const appWith = (...appRoutes: RouteLike[]): RouteLike => ({
  name: "(app)",
  state: stackOf(APP_STACK_KEY, appRoutes),
});
/** "(app)" behind a loader: the route is there, its stack isn't mounted. */
const appBehindLoader: RouteLike = { name: "(app)" };

/** The stack a state holds under the given key. */
function findStack(
  state: NavigationStateLike,
  key: string,
): NavigationStateLike {
  const pending = [state];
  for (let next = pending.pop(); next; next = pending.pop()) {
    if (next.key === key) return next;
    for (const route of next.routes) {
      if (route.state) pending.push(route.state);
    }
  }
  throw new Error(`No navigator with the key ${key}`);
}

/**
 * The route names a stack holds after POP_TO, as StackRouter works it out:
 * back to the nearest route with that name at or below the one in front, or
 * that route in place of the one in front when there is none.
 */
function routeNamesAfterPopTo(
  stack: NavigationStateLike,
  name: string,
): string[] {
  const names = stack.routes.map((route) => route.name);
  const frontIndex = stack.index ?? names.length - 1;
  const targetIndex = names.lastIndexOf(name, frontIndex);
  return targetIndex === -1
    ? [...names.slice(0, frontIndex), name]
    : names.slice(0, targetIndex + 1);
}

describe("getShowTabActions", () => {
  const popAppStackToTabs = (tabName: string) => ({
    type: "POP_TO",
    target: APP_STACK_KEY,
    payload: { name: "(tabs)", params: { screen: tabName, params: {} } },
  });
  const popRootStackToApp = {
    type: "POP_TO",
    target: ROOT_STACK_KEY,
    payload: { name: "(app)", merge: true },
  };
  const startAppOnTab = (tabName: string) => ({
    type: "POP_TO",
    target: ROOT_STACK_KEY,
    payload: {
      name: "(app)",
      params: {
        screen: "(tabs)",
        params: { screen: tabName, params: {} },
      },
    },
  });

  it("switches tabs when the tabs are on screen", () => {
    expect(
      getShowTabActions(containerWith(appWith(mountedTabs)), "plans"),
    ).toEqual([
      {
        type: "NAVIGATE",
        target: TABS_KEY,
        payload: { name: "plans", params: {} },
      },
    ]);
  });

  it("pops the app stack to the tabs when a screen is open over them", () => {
    const state = containerWith(appWith(mountedTabs, planDetail, entryForm));
    const actions = getShowTabActions(state, "home");

    expect(actions).toEqual([popAppStackToTabs("home")]);
    expect(
      routeNamesAfterPopTo(findStack(state, APP_STACK_KEY), "(tabs)"),
    ).toEqual(["(tabs)"]);
  });

  it.each([
    ["Settings", "settings"],
    ["a modal", "(modals)"],
    ["an invitation", "invitations/[token]"],
  ])(
    "leaves one copy of the tabs with %s in front and a screen open over the tabs",
    (_label, rootScreenName) => {
      const state = containerWith(appWith(mountedTabs, planDetail), {
        name: rootScreenName,
      });
      const actions = getShowTabActions(state, "home");

      // Each stack is popped by name. Nothing is navigated to, so neither
      // stack can gain a route.
      expect(actions).toEqual([popAppStackToTabs("home"), popRootStackToApp]);
      expect(
        routeNamesAfterPopTo(findStack(state, APP_STACK_KEY), "(tabs)"),
      ).toEqual(["(tabs)"]);
      expect(
        routeNamesAfterPopTo(findStack(state, ROOT_STACK_KEY), "(app)"),
      ).toEqual(["(app)"]);
    },
  );

  it("closes a root-level screen that is in front of the tabs", () => {
    const state = containerWith(appWith(mountedTabs), { name: "settings" });

    expect(getShowTabActions(state, "plans")).toEqual([
      popAppStackToTabs("plans"),
      popRootStackToApp,
    ]);
  });

  it("goes back to the nearest (app) under several root-level screens", () => {
    const state = containerWith(
      { name: "index" },
      appWith(mountedTabs, planDetail),
      { name: "settings" },
      { name: "(modals)" },
    );

    expect(getShowTabActions(state, "home")).toEqual([
      popAppStackToTabs("home"),
      popRootStackToApp,
    ]);
    expect(
      routeNamesAfterPopTo(findStack(state, ROOT_STACK_KEY), "(app)"),
    ).toEqual(["index", "(app)"]);
  });

  it("names the tab for the tab navigator while the welcome list stands in for it", () => {
    const state = containerWith(appWith({ name: "(tabs)" }));

    expect(getShowTabActions(state, "plans")).toEqual([
      popAppStackToTabs("plans"),
    ]);
  });

  it("starts the app stack on the tab while it is unmounted behind a loader", () => {
    expect(getShowTabActions(containerWith(appBehindLoader), "home")).toEqual([
      startAppOnTab("home"),
    ]);
    expect(
      getShowTabActions(
        containerWith(appBehindLoader, { name: "settings" }),
        "home",
      ),
    ).toEqual([startAppOnTab("home")]);
  });

  it("puts (app) in place of the screen in front when the root stack has none", () => {
    const state = containerWith({ name: "invitations/[token]" });

    expect(getShowTabActions(state, "home")).toEqual([startAppOnTab("home")]);
    expect(
      routeNamesAfterPopTo(findStack(state, ROOT_STACK_KEY), "(app)"),
    ).toEqual(["(app)"]);
  });

  it("has nothing to dispatch before the root stack is mounted", () => {
    expect(getShowTabActions(undefined, "home")).toBeNull();
    expect(getShowTabActions({ routes: [] }, "home")).toBeNull();
    expect(
      getShowTabActions({ index: 0, routes: [{ name: "__root" }] }, "home"),
    ).toBeNull();
  });
});

describe("getOpenAppScreenActions", () => {
  const planDetailScreen = {
    name: "plans/[planId]/index",
    params: { planId: "plan-7" },
  };
  const goToAppAndOpenScreen = {
    type: "POP_TO",
    target: ROOT_STACK_KEY,
    payload: {
      name: "(app)",
      params: {
        screen: "plans/[planId]/index",
        params: { planId: "plan-7" },
        // The stack starts with the tabs when it isn't mounted yet.
        initial: false,
      },
    },
  };

  it("opens the screen in the app stack when that stack is on screen", () => {
    const openInAppStack = {
      type: "NAVIGATE",
      target: APP_STACK_KEY,
      payload: planDetailScreen,
    };

    expect(
      getOpenAppScreenActions(
        containerWith(appWith(mountedTabs)),
        planDetailScreen,
      ),
    ).toEqual([openInAppStack]);
    expect(
      getOpenAppScreenActions(
        containerWith(appWith(mountedTabs, entryForm)),
        planDetailScreen,
      ),
    ).toEqual([openInAppStack]);
  });

  it("goes back to the (app) that is there with a root-level screen in front", () => {
    const state = containerWith(appWith(mountedTabs, entryForm), {
      name: "settings",
    });

    expect(getOpenAppScreenActions(state, planDetailScreen)).toEqual([
      goToAppAndOpenScreen,
    ]);
    // Popped to, not pushed: still one "(app)".
    expect(
      routeNamesAfterPopTo(findStack(state, ROOT_STACK_KEY), "(app)"),
    ).toEqual(["(app)"]);
  });

  it("keeps the tabs under the screen while the app stack is unmounted behind a loader", () => {
    expect(
      getOpenAppScreenActions(containerWith(appBehindLoader), planDetailScreen),
    ).toEqual([goToAppAndOpenScreen]);
  });

  it("puts (app) in place of the screen in front when the root stack has none", () => {
    expect(
      getOpenAppScreenActions(
        containerWith({ name: "invitations/[token]" }),
        planDetailScreen,
      ),
    ).toEqual([goToAppAndOpenScreen]);
  });

  it("has nothing to dispatch before the root stack is mounted", () => {
    expect(getOpenAppScreenActions(undefined, planDetailScreen)).toBeNull();
  });
});
