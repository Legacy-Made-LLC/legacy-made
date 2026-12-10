/**
 * Reading the navigation state
 *
 * Pure helpers over the state tree React Navigation keeps, so they can be
 * unit tested without a navigator.
 *
 * Shape of the tree in this app (Expo Router):
 *   __root → root stack → "(app)" → app stack → ["(tabs)", screens over it…]
 */

/** The part of a navigator's state these helpers read. */
export interface NavigationStateLike {
  /** Index of the focused route; missing on a state that hasn't settled */
  readonly index?: number;
  readonly routes: readonly {
    readonly name: string;
    readonly state?: NavigationStateLike;
  }[];
}

/** Name of the route group that holds the signed-in app. */
const APP_GROUP = "(app)";

/** Name of the route group that holds the tabs, first in the app stack. */
const TABS_GROUP = "(tabs)";

/**
 * Whether the tabs are what is on screen: the signed-in app is in front,
 * nothing is open over the tabs, and the tab navigator is mounted.
 *
 * This decides how to show a tab (see useShowTab):
 * - true: the link reaches the tab navigator, which switches tabs.
 * - false: a link pushed now would stop at a navigator higher up and add a
 *   second copy of the tabs, or of the whole signed-in app, on top. That is
 *   the case with a screen over the tabs, a modal in front, the welcome
 *   list in place of the tabs, or the app stack unmounted behind a loader.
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
