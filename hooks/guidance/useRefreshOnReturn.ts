/** Forms save on their own screens, so read again when this one comes back. */

import { useFocusEffect } from "expo-router";
import { useCallback, useRef } from "react";

export function useRefreshOnReturn(refresh: () => Promise<unknown>) {
  const seenOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (seenOnce.current) void refresh();
      seenOnce.current = true;
    }, [refresh]),
  );
}
