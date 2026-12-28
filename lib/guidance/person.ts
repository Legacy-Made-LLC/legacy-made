/**
 * Whose plan is on screen, and what to call them.
 *
 * Works with the plans of today and of caregiver mode (1.5.0). The fields
 * marked "1.5.0" are missing until then, and every plan someone owns is
 * simply their own.
 */

import type { Mode } from "./engine";

export interface PersonInput {
  isViewingSharedPlan: boolean;
  isReadOnly: boolean;
  plan: {
    id: string;
    /** 1.5.0 */
    planType?: string | null;
    /** 1.5.0: their first name */
    forName?: string | null;
    /** 1.5.0: what the owner calls them. Only the owner sees it. */
    forCalledName?: string | null;
  } | null;
  sharedPlanInfo: {
    ownerFirstName: string;
    planType?: string | null;
    forName?: string | null;
  } | null;
}

export interface GuidePerson {
  mode: Mode;
  /** Who the plan is for: "Mom" or "Linda". Empty on your own plan. */
  name: string;
  /** Who can make room on a full plan. Empty when that's you. */
  owner: string;
}

/** When no name was saved. Reads right in every sentence: "this person's". */
export const NO_NAME = "this person";

/** The same name at the start of a line: "This person's plan". */
export const atStart = (name: string | undefined) => {
  const n = name ?? NO_NAME;
  return n === NO_NAME ? "This person" : n;
};

const first = (...names: (string | null | undefined)[]) =>
  names.map((n) => n?.trim()).find(Boolean);

export function guidePerson(p: PersonInput): GuidePerson {
  if (p.isViewingSharedPlan) {
    const shared = p.sharedPlanInfo;
    const owner = first(shared?.ownerFirstName) ?? "The owner";
    const name =
      shared?.planType === "dependent"
        ? first(shared.forName)
        : first(shared?.ownerFirstName, shared?.forName);
    return {
      mode: p.isReadOnly ? "viewer" : "helper",
      name: name ?? NO_NAME,
      owner,
    };
  }
  if (p.plan?.planType === "dependent")
    return {
      mode: "dependent",
      name: first(p.plan.forCalledName, p.plan.forName) ?? NO_NAME,
      owner: "",
    };
  return { mode: "self", name: "", owner: "" };
}
