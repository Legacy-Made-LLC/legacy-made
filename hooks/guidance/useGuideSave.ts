/**
 * Saves for guided planning: swipe answers, "doesn't apply", marking a
 * section complete, and finishing the item a guided step added.
 *
 * - Answers go in their own rows and are always encrypted.
 * - A retry never lands in another plan (keepSaveInItsPlan).
 * - Saves for a plan run one at a time, so a fast swipe, Undo, swipe ends
 *   with the last thing the person did.
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { useApi } from "@/api";
import { ApiClientError } from "@/api/errors";
import type { ProgressRecord, TaskProgressData } from "@/api/types";
import { usePlan } from "@/data/PlanProvider";
import { toast } from "@/hooks/useToast";
import { encryptString } from "@/lib/crypto/aes";
import { useOptionalCrypto } from "@/lib/crypto/CryptoProvider";
import { dekForSave, EncryptionNotReadyError } from "@/lib/crypto/saveKey";
import type { AnswerRow } from "@/lib/guidance/answers";
import { TASK } from "@/lib/guidance/catalog";
import { sortRowKey, type GuideRecord } from "@/lib/guidance/engine";
import { logger } from "@/lib/logger";
import { queryKeys } from "@/lib/queryKeys";
import { keepSaveInItsPlan } from "@/lib/savePlan";
import { guideKeys } from "./guideKeys";

/** Saved values get copied along the way, so compare what they say. */
export const isSame = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

export type GuideChange =
  | { kind: "answer"; task: string; value: GuideRecord | undefined }
  | { kind: "status"; task: string; value: TaskProgressData | undefined };

type Rows = Record<string, unknown>;

/** Sets a row in a cached map, or removes it. */
const withRow = (rows: Rows | undefined, key: string, value: unknown): Rows => {
  const next = { ...rows };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next;
};

/** @param onFailed told about each change that was put back */
export function useGuideSave(onFailed?: (change: GuideChange) => void) {
  const queryClient = useQueryClient();
  const { planId, isReadOnly } = usePlan();
  const { client, progress, entries, messages } = useApi();
  const crypto = useOptionalCrypto();
  const saveKey = guideKeys.save(planId);

  const mutation = useMutation({
    mutationKey: saveKey,
    scope: { id: `lgps-${planId}` },
    mutationFn: async (change: GuideChange): Promise<void> => {
      if (!planId) throw new Error("Plan ID is required");
      if (isReadOnly) throw new Error("This plan is read-only");
      keepSaveInItsPlan(change, planId);

      const key =
        change.kind === "answer" ? sortRowKey(change.task) : change.task;
      if (change.value === undefined) {
        try {
          await progress.delete(planId, key);
        } catch (error) {
          // Already gone is what we wanted.
          if (!(error instanceof ApiClientError && error.statusCode === 404))
            throw error;
        }
        return;
      }
      if (change.kind === "status") {
        await progress.upsert(planId, key, change.value);
        return;
      }
      const dek = dekForSave(crypto);
      if (!dek) throw new EncryptionNotReadyError(); // never sent unencrypted
      const data: AnswerRow = {
        sort: await encryptString(JSON.stringify(change.value), dek),
      };
      await client.put<ProgressRecord>(`/plans/${planId}/progress/${key}`, {
        data,
      });
    },
    onMutate: async (change) => {
      if (!planId) return undefined;
      const queryKey =
        change.kind === "answer"
          ? guideKeys.answers(planId)
          : queryKeys.progress.all(planId);
      await queryClient.cancelQueries({ queryKey, exact: true });
      const before = queryClient.getQueryData<Rows>(queryKey)?.[change.task];
      queryClient.setQueryData<Rows>(queryKey, (rows) =>
        withRow(rows, change.task, change.value),
      );
      if (change.kind === "status")
        queryClient.setQueryData(
          queryKeys.progress.byKey(planId, change.task),
          change.value ?? null,
        );
      return { queryKey, before };
    },
    onError: (error, change, context) => {
      logger.error("Couldn't save a guided planning change", error);
      if (!context) return;
      // Put it back, unless they've changed it again since.
      queryClient.setQueryData<Rows>(context.queryKey, (rows) =>
        isSame(rows?.[change.task], change.value)
          ? withRow(rows, change.task, context.before)
          : rows,
      );
      onFailed?.(change);
      toast.error({ message: "That last change wasn't saved." });
    },
    onSettled: (_data, _error, change) => {
      if (!planId) return;
      if (change.kind === "status")
        queryClient.invalidateQueries({
          queryKey: queryKeys.progress.byKey(planId, change.task),
        });
      // Read back once the last waiting save is done, so an older answer
      // never flashes over a newer one.
      if (queryClient.isMutating({ mutationKey: saveKey }) === 1)
        queryClient.invalidateQueries({
          queryKey: queryKeys.progress.all(planId),
        });
    },
  });
  const save = mutation.mutate;

  /**
   * Marks the item a guided step added as finished. Sends only the status, so
   * nothing the person typed is rewritten. It never marks a section complete.
   */
  const finishItem = useCallback(
    async (task: string, itemId: string) => {
      if (!planId || isReadOnly) return;
      const { pillar } = TASK[task];
      const update = { completionStatus: "complete" } as const;
      try {
        if (pillar === "important_info") {
          await entries.update(planId, itemId, update);
          queryClient.invalidateQueries({
            queryKey: queryKeys.entries.all(planId),
          });
        } else if (pillar === "messages") {
          await messages.update(planId, itemId, update);
          queryClient.invalidateQueries({
            queryKey: queryKeys.messages.all(planId),
          });
        }
      } catch (error) {
        // Still saved, as a draft. The next screen says so.
        logger.error("Couldn't mark a guided item as finished", error);
      }
    },
    [entries, isReadOnly, messages, planId, queryClient],
  );

  return { save, finishItem };
}
