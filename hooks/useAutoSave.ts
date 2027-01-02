/**
 * useAutoSave - Debounced auto-save hook for forms
 *
 * Manages automatic saving of form data with debouncing, status tracking,
 * and creation/update logic for wishes.
 *
 * State machine:
 * idle → pending (data changed) → saving → saved (1.5s) → idle
 *                                    ↓
 *                                  error (persists until dismissed)
 *
 * The text of a failed save is kept until a later save works. Leaving the
 * form (flushSave) tries it again, and reports it if that fails too.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import {
  isSaveForAnotherPlan,
  SAVE_FOR_ANOTHER_PLAN_MESSAGE,
} from "@/lib/autoSavePlan";
import { logger } from "@/lib/logger";

import { toast } from "./useToast";

export type AutoSaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

export interface UseAutoSaveOptions<T> {
  /** Debounce delay in milliseconds (default: 600) */
  debounceMs?: number;
  /** Duration to show "saved" status before returning to idle (default: 1500) */
  savedDurationMs?: number;
  /** Callback to create a new record, returns the new ID */
  onCreate: (data: T) => Promise<string>;
  /** Callback to update an existing record */
  onUpdate: (id: string, data: T) => Promise<void>;
  /** Initial record ID (if editing existing) */
  initialId?: string;
  /**
   * Callback when save completes successfully (with id). Not called once
   * another plan is on screen (see planId).
   */
  onSaveComplete?: (id: string) => void;
  /** Callback when a save is about to start (after debounce, before network call) */
  onSaveInitiated?: () => void;
  /**
   * The plan on screen. The first one seen is the plan the form was opened
   * for. Once another plan is on screen no new save starts, because
   * onCreate and onUpdate write to whichever plan is open when they run.
   * A save already in flight still finishes, in the plan it started for.
   */
  planId?: string | null;
}

export interface TriggerSaveOptions {
  /** When true, bypass debounce and save immediately (for discrete changes like toggles/selects) */
  immediate?: boolean;
}

export interface UseAutoSaveReturn<T> {
  /** Current auto-save status */
  status: AutoSaveStatus;
  /** Error message if status is "error" */
  errorMessage?: string;
  /** Trigger a save. Debounced by default; pass { immediate: true } for discrete changes. */
  triggerSave: (data: T, isDirty: boolean, options?: TriggerSaveOptions) => void;
  /**
   * Immediately save anything unsaved, including the text of a save that
   * failed earlier. Returns the current recordId after flush. Rejects with
   * the save's error if it failed; the text is still kept.
   */
  flushSave: () => Promise<string | undefined>;
  /** Whether anything typed isn't saved: waiting, on its way, or failed. */
  hasUnsavedChanges: () => boolean;
  /** The same, as of this render, so a screen can react to it. */
  isUnsaved: boolean;
  /** Current record ID (undefined until first save for new records) */
  recordId: string | undefined;
  /** Dismiss error state, returning to idle */
  dismissError: () => void;
  /** Reset the hook state (e.g., when switching records). Drops unsaved text. */
  reset: (newId?: string) => void;
  /** Save to this record from now on, keeping any unsaved text. */
  adopt: (id: string) => void;
  /**
   * Save nothing until reset or adopt is called, because the person has to
   * choose first. Anything unsaved is kept, and counts as a failed save.
   */
  hold: (reason: string) => void;
}

export function useAutoSave<T>({
  debounceMs = 600,
  savedDurationMs = 1500,
  onCreate,
  onUpdate,
  initialId,
  onSaveComplete,
  onSaveInitiated,
  planId,
}: UseAutoSaveOptions<T>): UseAutoSaveReturn<T> {
  const [status, setStatus] = useState<AutoSaveStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | undefined>();
  const [recordId, setRecordId] = useState<string | undefined>(initialId);
  // Whether failedSaveRef holds anything, for rendering
  const [isSaveFailed, setIsSaveFailed] = useState(false);

  // Refs for managing debounce timer and pending data
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingDataRef = useRef<T | null>(null);
  const isSavingRef = useRef(false);
  // What the last save failed to store, until a later save starts
  const failedSaveRef = useRef<{ data: T; error: unknown } | null>(null);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Why nothing may be saved right now, if that's the case
  const heldRef = useRef<Error | null>(null);

  // Keep recordId ref in sync for use in async callbacks
  const recordIdRef = useRef(recordId);
  recordIdRef.current = recordId;

  // The plan the form was opened for, and the plan on screen now
  const openedForPlanIdRef = useRef(planId);
  if (!openedForPlanIdRef.current) openedForPlanIdRef.current = planId;
  const planIdRef = useRef(planId);
  planIdRef.current = planId;

  // Keep callbacks in refs to avoid effect dependencies
  const onCreateRef = useRef(onCreate);
  const onUpdateRef = useRef(onUpdate);
  const onSaveCompleteRef = useRef(onSaveComplete);
  const onSaveInitiatedRef = useRef(onSaveInitiated);
  onCreateRef.current = onCreate;
  onUpdateRef.current = onUpdate;
  onSaveCompleteRef.current = onSaveComplete;
  onSaveInitiatedRef.current = onSaveInitiated;

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  /** Let go of unsaved text that could only go to another plan now */
  const dropForAnotherPlan = useCallback(() => {
    pendingDataRef.current = null;
    failedSaveRef.current = null;
    setIsSaveFailed(false);
    logger.info("Autosave dropped: another plan is on screen");
    setErrorMessage(SAVE_FOR_ANOTHER_PLAN_MESSAGE);
    setStatus("error");
    // A plan switch closes the form, so the message on it may never be seen
    toast.error({ title: "Not saved", message: SAVE_FOR_ANOTHER_PLAN_MESSAGE });
  }, []);

  /**
   * Perform the actual save operation
   */
  const performSave = useCallback(async (data: T): Promise<void> => {
    // Never save to a plan the form wasn't opened for
    if (isSaveForAnotherPlan(openedForPlanIdRef.current, planIdRef.current)) {
      dropForAnotherPlan();
      return;
    }

    if (heldRef.current) {
      failedSaveRef.current = { data, error: heldRef.current };
      setIsSaveFailed(true);
      setErrorMessage(heldRef.current.message);
      setStatus("error");
      return;
    }

    if (isSavingRef.current) {
      // Already saving, queue this data for next save
      pendingDataRef.current = data;
      return;
    }

    isSavingRef.current = true;
    // Every save carries the whole form, so this one replaces a failed one
    failedSaveRef.current = null;
    setIsSaveFailed(false);
    setStatus("saving");
    setErrorMessage(undefined);
    onSaveInitiatedRef.current?.();

    try {
      let savedId: string;

      if (recordIdRef.current) {
        // Update existing record
        await onUpdateRef.current(recordIdRef.current, data);
        savedId = recordIdRef.current;
      } else {
        // Create new record
        savedId = await onCreateRef.current(data);
        setRecordId(savedId);
        recordIdRef.current = savedId;
      }

      // Notify completion. The forms upload their files here, encrypted with
      // the key of the plan on screen, so not once that is another plan: a
      // save that was in flight during a plan switch ends up here.
      if (isSaveForAnotherPlan(openedForPlanIdRef.current, planIdRef.current)) {
        logger.info("Autosave: skipped the after-save step, another plan is on screen");
      } else {
        onSaveCompleteRef.current?.(savedId);
      }

      // Clear any pending data that was queued
      const nextData = pendingDataRef.current;
      pendingDataRef.current = null;
      isSavingRef.current = false;

      // If there was pending data, save it now
      if (nextData) {
        await performSave(nextData);
        return;
      }

      // Show saved status
      setStatus("saved");

      // Clear saved timer if exists
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
      }

      // Return to idle after duration
      savedTimerRef.current = setTimeout(() => {
        setStatus("idle");
        savedTimerRef.current = null;
      }, savedDurationMs);
    } catch (error) {
      isSavingRef.current = false;
      if (isSaveForAnotherPlan(openedForPlanIdRef.current, planIdRef.current)) {
        dropForAnotherPlan();
        return;
      }

      // Keep the newest text. If it's still waiting for its debounce timer,
      // leave it there too: that save goes ahead as usual.
      failedSaveRef.current = { data: pendingDataRef.current ?? data, error };
      setIsSaveFailed(true);
      if (!debounceTimerRef.current) pendingDataRef.current = null;

      const message =
        error instanceof Error ? error.message : "Failed to save changes";
      setErrorMessage(message);
      setStatus("error");
    }
  }, [savedDurationMs, dropForAnotherPlan]);

  /**
   * Trigger a save with the given data.
   * - Default: debounced (for text field typing)
   * - { immediate: true }: bypasses debounce (for discrete changes like toggles, selects, pills)
   */
  const triggerSave = useCallback(
    (data: T, isDirty: boolean, options?: TriggerSaveOptions) => {
      // Don't save if not dirty
      if (!isDirty) {
        return;
      }

      if (options?.immediate) {
        // Clear any pending debounce timer since we're saving now
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = null;
        }
        pendingDataRef.current = null;
        performSave(data);
        return;
      }

      // Store the pending data
      pendingDataRef.current = data;

      // Clear existing timer
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }

      // Show pending status
      setStatus("pending");

      // Set debounce timer
      debounceTimerRef.current = setTimeout(() => {
        // Take the data: left in place, it would be saved a second time as
        // "queued" data when this save finishes
        const dataToSave = pendingDataRef.current;
        pendingDataRef.current = null;
        debounceTimerRef.current = null;

        if (dataToSave) {
          performSave(dataToSave);
        }
      }, debounceMs);
    },
    [debounceMs, performSave]
  );

  /**
   * Immediately flush any pending save (for navigation protection)
   */
  const flushSave = useCallback(async (): Promise<string | undefined> => {
    // Clear debounce timer
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    // If there's pending data, take it and save it now. Otherwise try the
    // text of a failed save again.
    const dataToSave = pendingDataRef.current ?? failedSaveRef.current?.data;
    pendingDataRef.current = null;
    if (dataToSave) {
      await performSave(dataToSave);
    }

    // Wait for any in-progress save to complete
    while (isSavingRef.current) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    // performSave doesn't throw, so say here that the text isn't saved
    if (failedSaveRef.current) throw failedSaveRef.current.error;

    // Return the current recordId from the ref (avoids stale React state)
    return recordIdRef.current;
  }, [performSave]);

  const hasUnsavedChanges = useCallback(
    () =>
      pendingDataRef.current !== null ||
      isSavingRef.current ||
      failedSaveRef.current !== null,
    [],
  );

  /**
   * Dismiss error state
   */
  const dismissError = useCallback(() => {
    if (status === "error") {
      setStatus("idle");
      setErrorMessage(undefined);
    }
  }, [status]);

  /**
   * Reset the hook state
   */
  const reset = useCallback((newId?: string) => {
    // Clear timers
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (savedTimerRef.current) {
      clearTimeout(savedTimerRef.current);
      savedTimerRef.current = null;
    }

    // Reset state
    pendingDataRef.current = null;
    failedSaveRef.current = null;
    heldRef.current = null;
    setIsSaveFailed(false);
    isSavingRef.current = false;
    setStatus("idle");
    setErrorMessage(undefined);
    setRecordId(newId);
    recordIdRef.current = newId;
  }, []);

  const adopt = useCallback((id: string) => {
    heldRef.current = null;
    setRecordId(id);
    recordIdRef.current = id;
  }, []);

  const hold = useCallback((reason: string) => {
    heldRef.current = new Error(reason);
  }, []);

  return {
    status,
    errorMessage,
    triggerSave,
    flushSave,
    hasUnsavedChanges,
    isUnsaved: status === "pending" || status === "saving" || isSaveFailed,
    recordId,
    dismissError,
    reset,
    adopt,
    hold,
  };
}
