/**
 * useSaveThenLeave - Saves what's left on a form before it closes
 *
 * If the save fails, the form stays open and the person chooses whether to
 * keep editing or discard, so nothing typed is lost without them knowing.
 */

import { useCallback, useRef } from "react";
import { Alert } from "react-native";

import type { UseAutoSaveReturn } from "@/hooks/useAutoSave";
import { isNewItemRefusal } from "@/lib/quotaDraft";

/**
 * @param autoSave - The form's autosave.
 * @returns Call with what closes the form, from a `beforeRemove` listener
 *   that prevented the default.
 */
export function useSaveThenLeave<T>({
  flushSave,
  recordId,
}: Pick<UseAutoSaveReturn<T>, "flushSave" | "recordId">) {
  // A save can take a while to fail; more taps on Back shouldn't each ask.
  const isLeavingRef = useRef(false);

  return useCallback(
    async (leave: () => void) => {
      if (isLeavingRef.current) return;
      isLeavingRef.current = true;
      try {
        await flushSave();
      } catch (error) {
        // Already reported by the query client's mutation cache.
        // A new item over the free plan's limit: the page opens its upgrade
        // prompt, and asks about the draft itself the next time.
        if (!recordId && isNewItemRefusal(error)) return;

        Alert.alert(
          "Could Not Save",
          "Your changes could not be saved. Discard them?",
          [
            { text: "Stay", style: "cancel" },
            { text: "Discard", style: "destructive", onPress: leave },
          ],
        );
        return;
      } finally {
        isLeavingRef.current = false;
      }
      leave();
    },
    [flushSave, recordId],
  );
}
