import { useEffect, useRef } from "react";
import { usePathname } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";

import { RELOAD_SAFE_PATHS } from "@/lib/resumeAction";
import { watchForUpdatesOnResume } from "@/lib/updatesOnResume";

/**
 * Applies downloaded OTA updates on resume, when a reload loses nothing.
 * Renders nothing; mount once inside QueryProvider and the router.
 */
export function UpdatesOnResume() {
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  // Subscribes to AppState, an external system. The callback reads the
  // latest route and mutation queue at resume time, so it never goes stale.
  useEffect(
    () =>
      watchForUpdatesOnResume(
        () =>
          queryClient.isMutating() === 0 &&
          RELOAD_SAFE_PATHS.has(pathnameRef.current),
      ),
    [queryClient],
  );

  return null;
}
