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

/**
 * Whether a screen is open over the tabs (plan detail, an entry form).
 *
 * Follows the focused route down to the "(app)" stack and checks whether
 * anything sits above its first route, the tabs.
 *
 * @param rootState the navigation container's root state, or undefined
 *   before it is ready
 * @returns false when the signed-in app isn't in front (a modal, sign-in)
 */
export function hasScreenOverTabs(
  rootState: NavigationStateLike | undefined,
): boolean {
  let state = rootState;
  while (state) {
    const focusedRoute = state.routes[state.index ?? 0];
    if (!focusedRoute) return false;
    if (focusedRoute.name === APP_GROUP) {
      return (focusedRoute.state?.index ?? 0) > 0;
    }
    state = focusedRoute.state;
  }
  return false;
}
