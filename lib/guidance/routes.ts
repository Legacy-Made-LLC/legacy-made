/**
 * Where a step's form lives.
 *
 * Guided steps use the app's own form screens, reached under /guide so a
 * "Done" button can sit below them. The normal routes are not changed.
 */

import { legacySections } from "@/constants/legacy-structure";
import { vaultSections } from "@/constants/vault-structure";
import { wishesSections } from "@/constants/wishes-structure";

import { TASK } from "./catalog";
import { readEvidence, type SavedItem } from "./engine";

/** A saved item, with what's needed to open it again. */
export interface GuideItem extends SavedItem {
  id: string;
  updatedAt: string;
}

export type FormTarget =
  | { area: "vault" | "legacy"; section: string; task: string; list: true }
  | { area: "wishes" | "legacy"; section: string; task: string; list: false }
  | { area: "family" };

const find = (
  sections: readonly {
    id: string;
    tasks: readonly { id: string; taskKey: string }[];
  }[],
  key: string,
) => {
  for (const section of sections) {
    const task = section.tasks.find((t) => t.taskKey === key);
    if (task) return { section: section.id, task: task.id };
  }
  throw new Error(`No screen for task ${key}`);
};

export function formTarget(key: string): FormTarget {
  switch (TASK[key].pillar) {
    case "family_access":
      return { area: "family" };
    case "important_info":
      return { area: "vault", ...find(vaultSections, key), list: true };
    case "wishes":
      return { area: "wishes", ...find(wishesSections, key), list: false };
    case "messages": {
      const at = find(legacySections, key);
      // "Your Story" is one form. The others are lists.
      return key === "messages.story"
        ? { area: "legacy", ...at, list: false }
        : { area: "legacy", ...at, list: true };
    }
  }
}

/**
 * The tab that lists who a plan is shared with: "family" today, "plans" from
 * 1.5.0. Read from the tabs that are really there, so neither version is sent
 * to a screen it doesn't have. Null when no tabs are open yet.
 */
export function sharingTab(state: unknown): string | null {
  if (typeof state !== "object" || state === null) return null;
  if ("routeNames" in state && Array.isArray(state.routeNames)) {
    const tab = ["family", "plans"].find(
      (name) =>
        Array.isArray(state.routeNames) &&
        state.routeNames.includes("information") &&
        state.routeNames.includes(name),
    );
    if (tab) return `/(app)/(tabs)/${tab}`;
  }
  const routes: unknown[] =
    "routes" in state && Array.isArray(state.routes) ? state.routes : [];
  for (const route of routes) {
    const found =
      typeof route === "object" && route !== null && "state" in route
        ? sharingTab(route.state)
        : null;
    if (found) return found;
  }
  return null;
}

/** The section's normal screen in the app, not the guided one. */
export function sectionRoute(key: string): string {
  const at = formTarget(key);
  return at.area === "family"
    ? "/family/contacts/new"
    : `/${at.area}/${at.section}/${at.task}`;
}

const SECTION_ORDER = [vaultSections, wishesSections, legacySections]
  .flatMap((sections) => sections.flatMap((section) => [...section.tasks]))
  .map((task) => task.taskKey);

/** Where a section comes in the app's own lists. */
export const sectionRank = (key: string) => SECTION_ORDER.indexOf(key);

/** The item to finish: a draft first, then anything missing the basics. */
export function itemToFinish(
  key: string,
  items: readonly GuideItem[],
): GuideItem | undefined {
  return (
    items.find((i) => i.completionStatus === "draft") ??
    items.find((i) => readEvidence(key, [i]).level !== "usable") ??
    items[0]
  );
}

/**
 * The guided route for a step.
 *
 * @param openItem an existing item to continue, or undefined to add one
 * @param newId the id a new item will be saved under
 */
export function formRoute(
  key: string,
  openItem: string | undefined,
  newId: string,
): string {
  const at = formTarget(key);
  if (at.area === "family") return "/family/contacts/new";
  const base = `/guide/${at.area}/${at.section}/${at.task}`;
  if (!at.list) return `${base}?guideKey=${key}`;
  return openItem
    ? `${base}/${openItem}?guideKey=${key}`
    : `${base}/${newId}?isNew=1&guideKey=${key}`;
}
