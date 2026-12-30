/**
 * What this device remembers about guided planning, per plan: the current
 * three steps, and whether the "already done" check was shown.
 *
 * Only section keys are kept, never anything the person wrote.
 */

import { useCallback, useMemo } from "react";

import { useKeyValue, useUserStorageValue } from "@/contexts/KeyValueContext";
import { usePlan } from "@/data/PlanProvider";
import { parsePath } from "@/lib/guidance/path";

export function useGuideMemory() {
  const { userStorage } = useKeyValue();
  const { planId } = usePlan();
  const pathKey = `lgps_path_${planId ?? "none"}`;
  const reviewedKey = `lgps_reviewed_${planId ?? "none"}`;

  const storedPath = useUserStorageValue({
    key: pathKey,
    get: (s) => s.getString(pathKey),
  });
  const reviewed = useUserStorageValue({
    key: reviewedKey,
    get: (s) => s.getBoolean(reviewedKey) ?? false,
  });

  const path = useMemo(() => parsePath(storedPath), [storedPath]);
  const setPath = useCallback(
    (next: string[]) => userStorage.set(pathKey, JSON.stringify(next)),
    [pathKey, userStorage],
  );
  const setReviewed = useCallback(
    () => userStorage.set(reviewedKey, true),
    [reviewedKey, userStorage],
  );

  return { path, setPath, reviewed, setReviewed };
}
