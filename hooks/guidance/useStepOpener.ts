/** Opens the right screen for a step, from Home or from the guided screens. */

import { randomUUID } from "expo-crypto";
import { type Href, useRouter } from "expo-router";
import { useCallback, useRef } from "react";

import { toast } from "@/hooks/useToast";
import { useUpgradePrompt } from "@/data/UpgradePromptContext";
import { TASK, type QuotaKey } from "@/lib/guidance/catalog";
import type { NextStep, PlanSnapshot } from "@/lib/guidance/engine";
import { pathWith } from "@/lib/guidance/path";
import { formRoute, itemToFinish, type GuideItem } from "@/lib/guidance/routes";

/** The paywall placements the app already uses for each limit. */
const PLACEMENT: Record<QuotaKey, string> = {
  entries: "info_limit_reached",
  wishes: "wishes_limit_reached",
  legacy_messages: "messages_limit_reached",
  trusted_contacts: "trusted_limit_reached",
};

/** Saved items that carry what's needed to open them again. */
const isOpenable = (item: object): item is GuideItem =>
  "id" in item && "updatedAt" in item;

export function useStepOpener() {
  const router = useRouter();
  const { showUpgradePrompt } = useUpgradePrompt();
  const lastOpened = useRef(0);

  return useCallback(
    (
      step: Pick<NextStep, "key" | "action">,
      s: PlanSnapshot,
      memory: { path: string[]; setPath: (path: string[]) => void },
    ) => {
      // A double tap would open two forms, one on top of the other
      const now = Date.now();
      if (now - lastOpened.current < 600) return;
      lastOpened.current = now;

      const { key, action } = step;
      memory.setPath(pathWith(memory.path, key, s));

      if (action === "check" || action === "ask") {
        router.push(`/guide?go=look&key=${key}` as Href);
        return;
      }
      const items = (s.items[key] ?? []).filter(isOpenable);
      const { quota } = TASK[key];
      if (action !== "finish" && s.room[quota].left <= 0) {
        // Paying for their own account wouldn't make room on someone else's.
        if (s.owner) {
          toast.info({
            title: "This plan is full",
            message: `${s.owner} can make room for more. Everything saved is still here.`,
          });
          return;
        }
        showUpgradePrompt({ placement: PLACEMENT[quota] });
        return;
      }
      const existing = action === "finish" ? itemToFinish(key, items) : null;
      router.push(formRoute(key, existing?.id, randomUUID()) as Href);
    },
    [router, showUpgradePrompt],
  );
}
