/**
 * useExistingItem - Points a form at the item that's already on the server
 *
 * Some forms have one item each (a wish, "your story"). It can appear while
 * the form is open: loaded late, stored by a save whose answer got lost, or
 * written by someone who shares the plan. Only in the last case do both have
 * words to lose, so the person chooses which to keep.
 */

import { useEffect, useRef } from "react";
import { Alert } from "react-native";

import type { UseAutoSaveReturn } from "@/hooks/useAutoSave";

interface UseExistingItemOptions<Item extends { id: string }, Data> {
  autoSave: Pick<
    UseAutoSaveReturn<Data>,
    | "adopt"
    | "flushSave"
    | "hasUnsavedChanges"
    | "hold"
    | "recordId"
    | "reset"
    | "status"
  >;
  /** The item on the server, if any */
  item: Item | undefined;
  /** Whether this form stored it, in a save that never got its answer */
  isOwnUnanswered: (item: Item) => boolean;
  /** Show the item on the server in the form, over what was typed */
  onKeepTheirs: () => void;
}

export function useExistingItem<Item extends { id: string }, Data>({
  autoSave,
  item,
  isOwnUnanswered,
  onKeepTheirs,
}: UseExistingItemOptions<Item, Data>) {
  const askedAboutRef = useRef<string | null>(null);

  useEffect(() => {
    // Skip the optimistic placeholder a create adds while in flight: if the
    // server refuses, the list rolls back and autosave must not keep the fake
    // id (later saves would update something that doesn't exist).
    if (!item || item.id.startsWith("temp-")) return;
    if (autoSave.recordId === item.id) return;

    if (!autoSave.hasUnsavedChanges()) {
      autoSave.reset(item.id);
      return;
    }
    // Unsaved words that already have an item of their own go there first. And
    // a save on its way may be what put this item here; its answer will tell.
    if (autoSave.recordId || autoSave.status === "saving") return;

    if (isOwnUnanswered(item)) {
      autoSave.adopt(item.id);
      return;
    }

    if (askedAboutRef.current === item.id) return;
    askedAboutRef.current = item.id;
    autoSave.hold("Someone else wrote here too, so yours isn\u2019t saved yet.");
    Alert.alert(
      "Someone else wrote here too",
      "While yours was waiting to be saved, something was added here, by someone who shares this plan or on another phone. Only one can be kept.",
      [
        {
          text: "Keep theirs",
          onPress: () => {
            autoSave.reset(item.id);
            onKeepTheirs();
          },
        },
        {
          text: "Replace it with mine",
          style: "destructive",
          onPress: () => {
            autoSave.adopt(item.id);
            // A failure shows on the form, and Back asks about it again.
            autoSave.flushSave().catch(() => {});
          },
        },
      ],
      { cancelable: false },
    );
  }, [item, autoSave, isOwnUnanswered, onKeepTheirs]);
}
