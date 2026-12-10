/**
 * Reading the navigation state, and working out what to dispatch
 *
 * Pure helpers over the state tree React Navigation keeps, so they can be
 * unit tested without a navigator.
 *
 * Shape of the tree in this app (Expo Router):
 *   "__root" → root stack → "(app)" → app stack → ["(tabs)", screens over it…]
 *
 * Next to "(app)" the root stack holds the root-level screens: Settings, the
 * modals, an invitation, sign-in and onboarding.
 */

/** The part of a navigator's state these helpers read. */
export interface NavigationStateLike {
  /** The navigator's key; missing on a state that hasn't settled */
  readonly key?: string;
  /** Index of the focused route; missing on a state that hasn't settled */
  readonly index?: number;
  readonly routes: readonly {
    readonly name: string;
    readonly state?: NavigationStateLike;
  }[];
}

/**
 * A screen inside a navigator, the way React Navigation carries it in the
 * params of the route that holds that navigator.
 */
export interface NestedScreenParams {
  /** Name of the screen in the nested navigator */
  readonly screen: string;
  /** That screen's own params; another NestedScreenParams goes a level down */
  readonly params?: NestedScreenParams | Readonly<Record<string, unknown>>;
  /**
   * false: a navigator that isn't mounted yet starts with its first screen
   * and opens `screen` over it, instead of starting with `screen` alone.
   */
  readonly initial?: boolean;
}

/** A navigation action for one navigator, ready for `navigationRef.dispatch`. */
export interface TargetedNavigationAction {
  readonly type: "NAVIGATE" | "POP_TO";
  /** Key of the navigator that handles the action */
  readonly target: string;
  readonly payload: {
    /** Name of the route to go to */
    readonly name: string;
    readonly params?: NestedScreenParams | Readonly<Record<string, unknown>>;
    /** true: keep the params the route already has */
    readonly merge?: boolean;
  };
}

/** Name of the only route of the navigator Expo Router puts around the app. */
const ROOT_SLOT = "__root";

/** Name of the route group that holds the signed-in app. */
const APP_GROUP = "(app)";

/** Name of the route group that holds the tabs, first in the app stack. */
const TABS_GROUP = "(tabs)";

/**
 * Whether the tabs are what is on screen: the signed-in app is in front,
 * nothing is open over the tabs, and the tab navigator is mounted.
 *
 * It is false with a screen over the tabs, a root-level screen in front, the
 * welcome list in place of the tabs, or the app stack unmounted behind a
 * loader.
 *
 * @param rootState the navigation container's root state, or undefined
 *   before it is ready
 */
export function isShowingTabs(
  rootState: NavigationStateLike | undefined,
): boolean {
  let state = rootState;
  while (state) {
    const focusedRoute = state.routes[state.index ?? 0];
    if (!focusedRoute) return false;
    if (focusedRoute.name === APP_GROUP) {
      const appStack = focusedRoute.state;
      if (!appStack || (appStack.index ?? 0) > 0) return false;
      const firstRoute = appStack.routes[0];
      return firstRoute?.name === TABS_GROUP && firstRoute.state !== undefined;
    }
    state = focusedRoute.state;
  }
  return false;
}

/** A navigator's state that has settled, so actions can be sent to it. */
type MountedState = NavigationStateLike & { readonly key: string };

/** Narrows a state to one that belongs to a mounted navigator. */
function isMounted(
  state: NavigationStateLike | undefined,
): state is MountedState {
  return state?.key !== undefined;
}

/** Where the signed-in app sits in the navigation tree. */
interface SignedInAppPosition {
  /** The root stack: "(app)" and the root-level screens */
  rootStack: MountedState;
  /** True when "(app)" is the root route in front */
  isAppInFront: boolean;
  /**
   * The app stack. Undefined when it isn't mounted: "(app)" is behind a
   * loader, or isn't in the root stack at or below the route in front.
   */
  appStack: MountedState | undefined;
}

/**
 * Find the root stack and the signed-in app in it.
 * @returns undefined when the root stack isn't mounted yet
 */
function locateSignedInApp(
  rootState: NavigationStateLike | undefined,
): SignedInAppPosition | undefined {
  const rootStack = rootState?.routes.find(
    (route) => route.name === ROOT_SLOT,
  )?.state;
  if (!isMounted(rootStack)) return undefined;

  // The nearest "(app)" at or below the route in front: the one a POP_TO
  // sent to the root stack goes back to.
  const frontIndex = rootStack.index ?? rootStack.routes.length - 1;
  for (let index = frontIndex; index >= 0; index--) {
    const route = rootStack.routes[index];
    if (route?.name !== APP_GROUP) continue;
    return {
      rootStack,
      isAppInFront: index === frontIndex,
      appStack: isMounted(route.state) ? route.state : undefined,
    };
  }
  return { rootStack, isAppInFront: false, appStack: undefined };
}

/**
 * What to dispatch to show one of the tabs with nothing open over them.
 *
 * Every case ends with one "(tabs)" in the app stack. A link can't promise
 * that: with a root-level screen in front it is resolved against the root
 * stack, and the app stack then adds a second "(tabs)" over a screen that
 * was open.
 *
 * - On the tabs: switch tabs.
 * - The app stack is mounted: pop it to the tabs and name the tab. When a
 *   root-level screen is in front, also pop the root stack to "(app)".
 * - The app stack isn't mounted (behind a loader, or "(app)" isn't under
 *   the screen in front): go to "(app)" in the root stack, with the tab as
 *   the screen its stack starts on.
 *
 * @param rootState the navigation container's root state
 * @param tabName route name of the tab inside "(tabs)", e.g. "home"
 * @returns the actions to dispatch in order, or null when the root stack
 *   isn't mounted yet
 */
export function getShowTabActions(
  rootState: NavigationStateLike | undefined,
  tabName: string,
): TargetedNavigationAction[] | null {
  const position = locateSignedInApp(rootState);
  if (!position) return null;
  const { rootStack, isAppInFront, appStack } = position;
  const tabScreen: NestedScreenParams = { screen: tabName, params: {} };

  // Case 1: no app stack to pop. Its stack starts from these params once it
  // mounts. When "(app)" isn't in the root stack, POP_TO puts it in place of
  // the screen in front.
  if (!appStack) {
    return [
      {
        type: "POP_TO",
        target: rootStack.key,
        payload: {
          name: APP_GROUP,
          params: { screen: TABS_GROUP, params: tabScreen },
        },
      },
    ];
  }

  // Case 2: the tabs are on screen, so the tab navigator can switch.
  const tabNavigator = appStack.routes[0]?.state;
  if (isShowingTabs(rootState) && isMounted(tabNavigator)) {
    return [
      {
        type: "NAVIGATE",
        target: tabNavigator.key,
        payload: { name: tabName, params: {} },
      },
    ];
  }

  // Case 3: close what is open over the tabs. The tab navigator reads the
  // tab from the params, now or when it mounts.
  const actions: TargetedNavigationAction[] = [
    {
      type: "POP_TO",
      target: appStack.key,
      payload: { name: TABS_GROUP, params: tabScreen },
    },
  ];
  // A root-level screen is in front: close it too. "merge" leaves the params
  // of "(app)" alone, so its stack isn't asked to navigate a second time.
  if (!isAppInFront) {
    actions.push({
      type: "POP_TO",
      target: rootStack.key,
      payload: { name: APP_GROUP, merge: true },
    });
  }
  return actions;
}

/**
 * What to dispatch to open a screen of the signed-in app over what is
 * already there, so Back returns to it (to the tabs, at least).
 *
 * - The app stack is on screen: open the screen in it.
 * - Otherwise (a root-level screen is in front, "(app)" is behind a loader,
 *   or it isn't in the root stack): go to "(app)" in the root stack, never
 *   add a second one, and have its stack open the screen. A stack that
 *   mounts later starts with the tabs and opens the screen over them.
 *
 * @param rootState the navigation container's root state
 * @param screen route name inside the app stack (e.g.
 *   "plans/[planId]/index") and its params
 * @returns the actions to dispatch in order, or null when the root stack
 *   isn't mounted yet
 */
export function getOpenAppScreenActions(
  rootState: NavigationStateLike | undefined,
  screen: {
    readonly name: string;
    readonly params: Readonly<Record<string, unknown>>;
  },
): TargetedNavigationAction[] | null {
  const position = locateSignedInApp(rootState);
  if (!position) return null;
  const { rootStack, isAppInFront, appStack } = position;

  if (isAppInFront && appStack) {
    return [
      {
        type: "NAVIGATE",
        target: appStack.key,
        payload: { name: screen.name, params: screen.params },
      },
    ];
  }

  return [
    {
      type: "POP_TO",
      target: rootStack.key,
      payload: {
        name: APP_GROUP,
        params: { screen: screen.name, params: screen.params, initial: false },
      },
    },
  ];
}
