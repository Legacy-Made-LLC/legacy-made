/**
 * usePauseSwipeBack - Turns off the iPhone's swipe back for a while
 *
 * iOS closes the screen as soon as the swipe ends, before a `beforeRemove`
 * listener can prevent it. The listener still asks "Stay or Discard?", but
 * Stay can't bring the form back. The Back button waits for the answer, so
 * that's the way out while something isn't saved.
 *
 * `usePreventRemove` is meant for this, but doesn't put the screen back with
 * react-native-screens 4.23 (`iosPreventReattachmentOfDismissedScreens`).
 */

import { useNavigation } from "expo-router";
import { useEffect } from "react";

/**
 * @param paused - True only while leaving may need to ask, so that swiping
 *   back works the rest of the time.
 */
export function usePauseSwipeBack(paused: boolean) {
  const navigation = useNavigation();

  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !paused });
  }, [navigation, paused]);
}
