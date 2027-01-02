/**
 * Recovery documents made on this phone that nobody has confirmed saving
 *
 * The server holds a new document before its words have been saved anywhere.
 * If the app closes at that point, the words are gone, and counting the
 * document would tell people they're protected when they aren't. So this phone
 * notes it before the words are made, until the person says they have them.
 */

import type { DekRecord } from "@/api/keys";
import { globalStorage } from "@/lib/kv";
import { logger } from "@/lib/logger";

/** Per plan: what tells an unsaved document apart from every other one. */
interface UnsavedDocument {
  /** Copies that were there before, whose words someone may have */
  before: string[];
  /** The new document's copies. Missing if the app closed before the answer. */
  made?: string[];
}

const keyFor = (planId: string) => `unsaved-recovery-document.${planId}`;

const isRecoveryCopy = (record: DekRecord) => record.dekType === "recovery";

function read(planId: string): UnsavedDocument | null {
  const stored = globalStorage.getString(keyFor(planId));
  if (!stored) return null;
  try {
    return JSON.parse(stored) as UnsavedDocument;
  } catch (err) {
    logger.error("E2EE: Unreadable note about a recovery document", err);
    return { before: [] };
  }
}

const write = (planId: string, document: UnsavedDocument) =>
  globalStorage.set(keyFor(planId), JSON.stringify(document));

function isUnsaved(record: DekRecord): boolean {
  const document = read(record.planId);
  if (!document || document.before.includes(record.id)) return false;
  // A copy that is neither old nor ours was made on another phone.
  return !document.made || document.made.includes(record.id);
}

/**
 * Call before a document is made.
 *
 * @param planIds the plans it's for
 * @param records the copies on the server now
 */
export function noteUnsavedDocument(
  planIds: string[],
  records: DekRecord[],
): void {
  const usable = withoutUnsavedDocuments(records).filter(isRecoveryCopy);
  for (const planId of planIds) {
    write(planId, {
      before: usable.filter((r) => r.planId === planId).map((r) => r.id),
    });
  }
}

/** Call with the server's answer for a plan, once the document is stored. */
export function noteUnsavedCopies(planId: string, records: DekRecord[]): void {
  const document = read(planId);
  if (!document) return;
  const made = records
    .filter((r) => isRecoveryCopy(r) && r.planId === planId)
    .map((r) => r.id);
  write(planId, { ...document, made });
}

/** Call once the person has the words, or the document has been removed. */
export function clearUnsavedDocument(planIds: string[]): void {
  for (const planId of planIds) globalStorage.remove(keyFor(planId));
}

/** The copies, less those of a document nobody has confirmed saving. */
export function withoutUnsavedDocuments(records: DekRecord[]): DekRecord[] {
  return records.filter((r) => !isRecoveryCopy(r) || !isUnsaved(r));
}
