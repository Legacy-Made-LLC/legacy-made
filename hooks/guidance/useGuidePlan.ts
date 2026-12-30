/**
 * Everything the guidance logic needs about the plan on screen, decrypted on
 * this device: status, swipe answers, saved items and room left.
 *
 * It says "ready" only when all of it has loaded and the plan's key is here.
 * Anything less must never look like an empty plan.
 */

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useApi } from "@/api";
import type { QuotaFeature } from "@/api/types";
import { useEntitlements } from "@/data/EntitlementsProvider";
import { usePlan } from "@/data/PlanProvider";
import { useAllProgressQuery, useTrustedContactsQuery } from "@/hooks/queries";
import { decryptString } from "@/lib/crypto/aes";
import { useOptionalCrypto } from "@/lib/crypto/CryptoProvider";
import { decryptIfEncrypted } from "@/lib/crypto/entryEncryption";
import { parseAnswer, sealedAnswer, taskOfRow } from "@/lib/guidance/answers";
import type { GuideRecord, PlanSnapshot } from "@/lib/guidance/engine";
import { guidePerson } from "@/lib/guidance/person";
import type { GuideItem } from "@/lib/guidance/routes";
import { logger } from "@/lib/logger";
import { DEFAULT_ENTITLEMENTS } from "@/lib/quota";
import { guideKeys } from "./guideKeys";

type Items = Record<string, GuideItem[]>;
type Answers = Record<string, GuideRecord>;

/** The parts of an entry, wish or message that are used here. */
interface SavedRow {
  id: string;
  taskKey: string;
  title: string | null;
  notes: string | null;
  metadata: Record<string, unknown>;
  completionStatus?: string | null;
  files?: unknown[];
  updatedAt: string;
}

export interface GuidePlan {
  status: "loading" | "ready" | "error";
  snapshot: PlanSnapshot;
  items: Items;
  /**
   * Reads saved items again. Call when coming back from a form.
   * Null when they couldn't be read, which never means nothing is saved.
   */
  refreshItems: () => Promise<Items | null>;
}

/** Without signal a read can wait forever. Stop waiting after this long. */
const REFRESH_LIMIT_MS = 8_000;

/** A new account's key takes a moment to be made. Don't give up on it early. */
const KEY_GRACE_MS = 5_000;

const NO_ITEMS: Items = {};
const NO_ANSWERS: Answers = {};

/** True once `on` has been true for a while without a break. */
function useLasting(on: boolean, ms: number): boolean {
  const [lasted, setLasted] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setLasted(true), ms);
    return () => {
      clearTimeout(timer);
      setLasted(false);
    };
  }, [on, ms]);
  return on && lasted;
}

export function useGuidePlan(): GuidePlan {
  const queryClient = useQueryClient();
  const { plan, planId, isViewingSharedPlan, sharedPlanInfo, isReadOnly } =
    usePlan();
  const { entries, wishes, messages, progress } = useApi();
  const crypto = useOptionalCrypto();
  const dek = crypto?.activeDEK ?? null;
  // The plan on screen, not the person's own: someone who was only invited
  // has no plan of their own, so `isReady` would never be true for them.
  const keyReady = !!crypto && crypto.isActivePlanReady && !!dek;

  const progressQuery = useAllProgressQuery();
  const contactsQuery = useTrustedContactsQuery();
  const {
    entitlements,
    getRemainingQuota,
    isLoading: limitsLoading,
    error: limitsError,
  } = useEntitlements();

  const answersQuery = useQuery({
    queryKey: guideKeys.answers(planId ?? ""),
    queryFn: async (): Promise<Answers> => {
      if (!planId || !dek) throw new Error("The plan isn't ready");
      const answers: Answers = {};
      for (const row of await progress.listAll(planId)) {
        const task = taskOfRow(row.key);
        const sealed = task ? sealedAnswer(row.data) : null;
        if (!task || !sealed) continue;
        try {
          const record = parseAnswer(await decryptString(sealed, dek));
          if (record) answers[task] = record;
        } catch (error) {
          // The worst case is being asked this card again.
          logger.error("Couldn't read a guided planning answer", error);
        }
      }
      return answers;
    },
    enabled: !!planId && keyReady,
  });

  const itemsQuery = useQuery({
    queryKey: guideKeys.items(planId ?? ""),
    queryFn: async (): Promise<Items> => {
      if (!planId || !dek) throw new Error("The plan isn't ready");
      const lists: SavedRow[][] = await Promise.all([
        entries.listAll(planId),
        wishes.listAll(planId),
        messages.listAll(planId),
      ]);
      const items: Items = {};
      for (const row of lists.flat()) {
        let open = row;
        try {
          open = await decryptIfEncrypted(row, dek);
        } catch (error) {
          // Left encrypted: the logic treats it as locked, never as missing.
          logger.error("Couldn't open a saved item for guidance", error);
        }
        (items[row.taskKey] ??= []).push({
          id: open.id,
          updatedAt: open.updatedAt,
          title: open.title,
          notes: open.notes,
          metadata: open.metadata,
          completionStatus:
            open.completionStatus === "draft" ? "draft" : "complete",
          files: open.files?.length ?? 0,
        });
      }
      return items;
    },
    enabled: !!planId && keyReady,
  });

  const refreshItems = useCallback(async () => {
    if (!planId) return null;
    const queryKey = guideKeys.items(planId);
    const readAt = () =>
      queryClient.getQueryState(queryKey)?.dataUpdatedAt ?? 0;
    const before = readAt();
    await Promise.race([
      queryClient.refetchQueries({ queryKey, exact: true }),
      new Promise((resolve) => setTimeout(resolve, REFRESH_LIMIT_MS)),
    ]);
    return readAt() > before
      ? (queryClient.getQueryData<Items>(queryKey) ?? null)
      : null;
  }, [planId, queryClient]);

  // A failed refresh keeps what was already loaded, so a moment without
  // signal doesn't interrupt anyone. Only a failed first load is an error.
  // Only the owner sees the full list of people, so only their plan needs it.
  const queries = isViewingSharedPlan
    ? [progressQuery, answersQuery, itemsQuery]
    : [progressQuery, contactsQuery, answersQuery, itemsQuery];
  const failed =
    queries.some((q) => q.isError && q.data === undefined) ||
    (!!limitsError && entitlements === DEFAULT_ENTITLEMENTS);
  // Saved items and answers only ever load with the key in hand. Once they
  // have, the key being reloaded (back from the background) changes nothing.
  const loaded =
    !limitsLoading && !failed && queries.every((q) => q.data !== undefined);

  // Still no key, and none on its way: stop waiting and show today's card.
  const keyMissing = useLasting(
    !!planId &&
      !keyReady &&
      (!crypto || (!crypto.isLoading && !crypto.isActiveDEKLoading)),
    KEY_GRACE_MS,
  );

  const progressRows = progressQuery.data;
  const contacts = isViewingSharedPlan ? undefined : contactsQuery.data;
  const answers = answersQuery.data ?? NO_ANSWERS;
  const saved = itemsQuery.data ?? NO_ITEMS;

  const items = useMemo<Items>(() => {
    const people = (contacts ?? [])
      .filter((c) => ["pending", "accepted"].includes(c.accessStatus))
      .map((c) => ({
        id: c.id,
        updatedAt: c.updatedAt,
        metadata: { accessStatus: c.accessStatus },
      }));
    return people.length > 0 ? { ...saved, "family.access": people } : saved;
  }, [contacts, saved]);

  const snapshot = useMemo<PlanSnapshot>(() => {
    const room = (feature: QuotaFeature) => ({
      left: getRemainingQuota(feature),
    });
    return {
      ...guidePerson({ plan, sharedPlanInfo, isViewingSharedPlan, isReadOnly }),
      progress: progressRows ?? {},
      records: answers,
      items,
      room: {
        entries: room("entries"),
        wishes: room("wishes"),
        legacy_messages: room("legacy_messages"),
        trusted_contacts: room("trusted_contacts"),
      },
      loaded,
      now: new Date().toISOString(),
    };
  }, [
    answers,
    getRemainingQuota,
    isReadOnly,
    isViewingSharedPlan,
    items,
    loaded,
    plan,
    progressRows,
    sharedPlanInfo,
  ]);

  return {
    status: loaded ? "ready" : failed || keyMissing ? "error" : "loading",
    snapshot,
    items,
    refreshItems,
  };
}
