/**
 * Creating an item once, even when the server's answer gets lost
 *
 * On a slow connection a create can reach the server while its answer never
 * gets back. Trying again then makes a second copy, or is refused forever
 * because the item's id is taken. So a create that went unanswered is
 * remembered, and the next try looks for it first and updates it instead.
 */

import { ApiClientError } from "@/api/errors";

/** The parts of an item that say whose words they are. */
export interface ItemContent {
  id?: string;
  title?: string | null;
  notes?: string | null;
  metadata: unknown;
}

/** JSON with its keys in order, and nothing for what JSON leaves out. */
function toComparable(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : inner,
  );
}

const contentOf = ({ title, notes, metadata }: ItemContent) =>
  toComparable([title ?? null, notes ?? null, metadata]);

/** Whether the server said no, so nothing was stored. */
function isRefusal(error: unknown): boolean {
  if ((error as { code?: unknown } | null)?.code === "QUOTA_EXCEEDED") {
    return true;
  }
  return (
    error instanceof ApiClientError &&
    error.statusCode >= 400 &&
    error.statusCode < 500 &&
    error.statusCode !== 408
  );
}

/** A create request without what an update can't change. */
export function toUpdateRequest<Request extends object>(request: Request) {
  const fixed = new Set(["id", "planId", "taskKey"]);
  return Object.fromEntries(
    Object.entries(request).filter(([key]) => !fixed.has(key)),
  );
}

/** The creates one form has sent without getting an answer. */
export class UnansweredCreates {
  private sent: { planId: string; item: ItemContent }[] = [];

  /** Whether an item on the server is one of these. */
  includes(planId: string, item: ItemContent): boolean {
    return this.sent.some(
      (create) =>
        create.planId === planId &&
        // Two items can say the same, so go by the id where the form chose one
        (create.item.id !== undefined
          ? create.item.id === item.id
          : contentOf(create.item) === contentOf(item)),
    );
  }

  /**
   * @param planId the plan the item belongs in
   * @param item what is being saved, before encryption
   * @param list the items already there, decrypted
   * @param create stores it as a new item
   * @param update stores it over the one an earlier try made
   */
  async createOnce<Saved>({
    planId,
    item,
    list,
    create,
    update,
  }: {
    planId: string;
    item: ItemContent;
    list: () => Promise<(ItemContent & { id: string })[]>;
    create: () => Promise<Saved>;
    update: (id: string) => Promise<Saved>;
  }): Promise<Saved> {
    let saved: Saved;
    const earlier = this.sent.some((sent) => sent.planId === planId)
      ? (await list()).find((existing) => this.includes(planId, existing))
      : undefined;

    if (earlier) {
      saved = await update(earlier.id);
    } else {
      const sent = { planId, item };
      this.sent.push(sent);
      try {
        saved = await create();
      } catch (error) {
        if (isRefusal(error)) this.sent = this.sent.filter((s) => s !== sent);
        throw error;
      }
    }
    this.sent = this.sent.filter((s) => s.planId !== planId);
    return saved;
  }
}
