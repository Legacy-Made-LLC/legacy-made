/**
 * What an item needs before it can be marked finished.
 *
 * One identifying detail per section, and nothing more: people often don't
 * have every detail at hand, and a draft can always be saved without it.
 */

/** The parts of an entry or message the check reads. */
export interface FinishableItem {
  title?: string | null;
  notes?: string | null;
  metadata: Record<string, unknown>;
  /** Number of attached files, uploaded or not */
  files?: number;
}

interface FinishRule {
  ok: (item: FinishableItem) => boolean;
  /** Says what to add, as a title */
  ask: string;
}

const isFilled = (value: unknown): boolean =>
  typeof value === "string" && value.trim() !== "";

const has = (item: FinishableItem, ...fields: string[]): boolean =>
  fields.some((field) => isFilled(item.metadata[field]));

/** Forms save a blank name as "Draft", so that isn't a name. */
const isNamed = (item: FinishableItem): boolean =>
  isFilled(item.title) && item.title?.trim() !== "Draft";

const contact: FinishRule = {
  ok: (item) => has(item, "firstName", "lastName"),
  ask: "Add their name first",
};

const document: FinishRule = {
  ok: (item) => has(item, "location") || !!item.files,
  ask: "Add where it's kept, or a copy, first",
};

const digital: FinishRule = {
  ok: (item) =>
    isNamed(item) ||
    has(item, "service", "username", "notes") ||
    isFilled(item.notes),
  ask: "Add which account or device this is first",
};

const RULES: Record<string, FinishRule> = {
  "contacts.primary": contact,
  "contacts.backup": contact,
  people: contact,
  financial: {
    ok: (item) => has(item, "institution"),
    ask: "Add the bank or institution first",
  },
  insurance: {
    ok: (item) => has(item, "provider"),
    ask: "Add the insurance provider first",
  },
  "documents.legal": document,
  "documents.other": document,
  property: {
    // Its type ("Primary Home") already says what it is, so any detail counts.
    ok: (item) =>
      has(
        item,
        "addressDescription",
        "lienHolder",
        "documentsLocation",
        "keyLocation",
        "notes",
      ),
    ask: "Add an address or description first",
  },
  pets: { ok: isNamed, ask: "Add the pet's name first" },
  "digital.email": digital,
  "digital.passwords": {
    ok: digital.ok,
    ask: "Add a name, or where passwords are kept, first",
  },
  "digital.devices": digital,
  "digital.social": digital,
  "messages.people": {
    ok: (item) => has(item, "recipientName"),
    ask: "Add who this message is for first",
  },
  "messages.future": {
    ok: (item) => has(item, "occasion"),
    ask: "Add the occasion first",
  },
};

/**
 * What to add before this item can be marked finished.
 *
 * @param taskKey - the section the item belongs to
 * @returns the request to show, or null when nothing is missing
 */
export function missingToFinish(
  taskKey: string | undefined,
  item: FinishableItem,
): string | null {
  const rule = taskKey ? RULES[taskKey] : undefined;
  // Still encrypted: something is there, so never call it missing.
  if (!rule || item.metadata.isEncrypted === true) return null;
  return rule.ok(item) ? null : rule.ask;
}

/**
 * What to add before a section can be marked complete: at least one of its
 * items has to say what it is. Null when nothing is missing, or when there are
 * no items to judge.
 */
export function missingToComplete(
  taskKey: string,
  items: FinishableItem[],
): string | null {
  const asks = items.map((item) => missingToFinish(taskKey, item));
  return asks.includes(null) ? null : (asks[0] ?? null);
}

/** Shown under either request. */
export const FINISH_HINT =
  "One detail is enough. Everything else is optional and can wait.";
