import { Redirect } from "expo-router";

/**
 * Expo Router's screen for any path the app has no route for, such as an old
 * or mistyped link. Replaces the default "Unmatched Route" screen.
 *
 * Sends the person to the app's start (`app/index.tsx`), which waits for
 * sign-in state and then opens Home, onboarding or sign-in. Not `/home`: the
 * `(app)` guard reads a not-yet-loaded session as signed out and skips
 * onboarding.
 */
export default function NotFound() {
  return <Redirect href="/" />;
}
