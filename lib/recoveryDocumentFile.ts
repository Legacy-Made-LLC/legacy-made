/**
 * The recovery document as a file on this phone, before it's saved elsewhere
 */

import { File, Paths } from "expo-file-system";

/** What people look for in Files, in an email or on a printout. */
export const RECOVERY_DOCUMENT_NAME = "Legacy Made Recovery Document.pdf";

/**
 * Gives the PDF a name people can recognize. Printing to a file names it with
 * a random id.
 *
 * @returns Where the PDF is now.
 */
export function nameRecoveryDocument(printedUri: string): string {
  deleteRecoveryDocument();
  const document = new File(printedUri);
  document.move(new File(Paths.cache, RECOVERY_DOCUMENT_NAME));
  return document.uri;
}

/** Removes this phone's own copy: it has the recovery words in plain text. */
export function deleteRecoveryDocument(): void {
  const document = new File(Paths.cache, RECOVERY_DOCUMENT_NAME);
  if (document.exists) document.delete();
}
