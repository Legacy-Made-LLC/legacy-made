/** What a check-in shows about a finished section. */

import type { SavedItem } from "./engine";

const MOST_NAMES = 3;

const text = (x: unknown) => (typeof x === "string" ? x.trim() : "");

/** What someone would call a saved item: a person, a bank, an insurer, a pet. */
function nameOf(item: SavedItem): string {
  const m = item.metadata;
  const title = text(item.title);
  return (
    [text(m.firstName), text(m.lastName)].filter(Boolean).join(" ") ||
    text(m.institution) ||
    text(m.provider) ||
    // The app's own stand-in for a blank name
    (title === "Draft" ? "" : title)
  );
}

/** "Chase, Ally and 2 more", or an empty string when there's nothing to name. */
export function savedNames(items: readonly SavedItem[] = []): string {
  const names = [...new Set(items.map(nameOf).filter(Boolean))];
  if (names.length <= 1) return names[0] ?? "";
  if (names.length <= MOST_NAMES)
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const shown = names.slice(0, MOST_NAMES - 1);
  return `${shown.join(", ")} and ${names.length - shown.length} more`;
}

/** "June 2026", or an empty string for a date that can't be read. */
export function monthAndYear(iso: string | null): string {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString("en-US", { month: "long", year: "numeric" })
    : "";
}
