/**
 * The switch for guided planning. Off unless a build sets it.
 *
 * While it's off, Home shows exactly what it shows today, no guided-planning
 * query runs, and /guide sends people back to Home.
 *
 * To try it: EXPO_PUBLIC_GUIDED_PLANNING=1 npm run ios
 */
export const GUIDED_PLANNING =
  process.env.EXPO_PUBLIC_GUIDED_PLANNING === "1";
