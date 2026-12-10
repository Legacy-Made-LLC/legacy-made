/**
 * Plan display names
 *
 * How a plan and the person it is about are named in the app.
 * - A plan's name: its nickname if the owner gave it one, else "My plan" for
 *   the user's own plan and "{first name}'s plan" for anyone else's.
 * - In running text about a plan the user manages, the person is named the
 *   way the user calls them ("Mom"), falling back to their first name.
 * - Each plan has a quiet accent color for its initial chip, so plans are
 *   easy to tell apart in lists and in the header.
 */

import type { Plan, SharedPlan } from "@/api/types";
import { colors } from "@/constants/theme";

/** Name of the user's own plan when it has no nickname. */
export const OWN_PLAN_NAME = "My plan";

/** "Linda" -> "Linda's". Always 's, also after a name ending in s. */
export function possessive(name: string): string {
  return `${name}’s`;
}

/**
 * The name of a plan the user owns.
 * @returns the nickname, else "My plan" or "{first name}'s plan"
 */
export function getOwnedPlanName(plan: Plan): string {
  const nickname = plan.nickname?.trim();
  if (nickname) return nickname;

  const forName = plan.forName?.trim();
  if (plan.planType === "dependent" && forName) {
    return `${possessive(forName)} plan`;
  }
  return OWN_PLAN_NAME;
}

/**
 * The name of a plan the user owns, for use inside a sentence.
 *
 * The user's own plan with no nickname is "My plan" as a label, which reads
 * oddly in text the app says to the user ("Turn off … for My plan?"), so
 * here it is "your plan". Every other plan keeps its name.
 *
 * @param position "start" when the name opens the sentence ("Your plan"),
 *   "middle" (the default) anywhere else ("your plan")
 */
export function getOwnedPlanNameInSentence(
  plan: Plan,
  position: "start" | "middle" = "middle",
): string {
  const name = getOwnedPlanName(plan);
  if (name !== OWN_PLAN_NAME) return name;
  return position === "start" ? "Your plan" : "your plan";
}

/**
 * First name of the person a plan shared with the user is about: the person
 * it is managed for, else the owner.
 */
export function getSharedPlanSubjectName(sharedPlan: SharedPlan): string {
  const forName = sharedPlan.forName?.trim();
  if (sharedPlan.planType === "dependent" && forName) return forName;
  return sharedPlan.ownerFirstName;
}

/** The name of a plan shared with the user: "{first name}'s plan". */
export function getSharedPlanName(sharedPlan: SharedPlan): string {
  return `${possessive(getSharedPlanSubjectName(sharedPlan))} plan`;
}

/**
 * Who a shared plan comes from, as a short line under its name.
 * @returns "Managed by Sarah Ray" for a plan about someone else, else
 *   "Shared by Sarah Ray"
 */
export function describeSharedPlanOwner(sharedPlan: SharedPlan): string {
  const owner =
    `${sharedPlan.ownerFirstName} ${sharedPlan.ownerLastName}`.trim();
  const isManagedForSomeone =
    sharedPlan.planType === "dependent" && Boolean(sharedPlan.forName?.trim());
  return isManagedForSomeone ? `Managed by ${owner}` : `Shared by ${owner}`;
}

/**
 * How to name the person a managed plan is about in text shown to its owner:
 * what the owner calls them, else their first name.
 * @returns null for the user's own plan
 */
export function getStewardSubjectName(plan: Plan): string | null {
  if (plan.planType !== "dependent") return null;
  return plan.forCalledName?.trim() || plan.forName?.trim() || null;
}

/**
 * Join names for running text.
 * @returns "A", "A and B", or "A, B, and C"
 */
export function formatNameList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

/**
 * Names of some of the plans the user owns, for text like "Doesn't cover
 * Linda's plan yet".
 * @param ownedPlans every plan the user owns; sets the order of the names
 * @param planIds the plans to name; ids not in `ownedPlans` are left out
 */
export function getOwnedPlanNames(
  ownedPlans: Plan[],
  planIds: readonly string[],
): string[] {
  return ownedPlans
    .filter((plan) => planIds.includes(plan.id))
    .map(getOwnedPlanName);
}

/** Colors of a plan's initial chip. */
export interface PlanAccent {
  /** Chip fill */
  background: string;
  /** Color of the initial drawn on the chip */
  text: string;
}

/** The user's own plan is always the primary sage. */
export const OWN_PLAN_ACCENT: PlanAccent = {
  background: colors.primary,
  text: colors.surface,
};

/**
 * Accents for every other plan: the theme's lavender, blue and blush, each
 * as a solid chip and as a soft tint. Sage is left out so it stays the mark
 * of the user's own plan.
 */
export const PLAN_ACCENT_PALETTE: readonly PlanAccent[] = [
  { background: colors.featureWishes, text: colors.featureWishesDark },
  { background: colors.featureLegacy, text: colors.featureLegacyDark },
  { background: colors.featureFamily, text: colors.featureFamilyDark },
  { background: colors.featureWishesTint, text: colors.featureWishesDark },
  { background: colors.featureLegacyTint, text: colors.featureLegacyDark },
  { background: colors.featureFamilyTint, text: colors.featureFamilyDark },
];

/** FNV-1a hash of a string, as an unsigned 32-bit integer. */
function hashString(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * The accent color of a plan's chip.
 *
 * - The user's own plan: sage.
 * - Any other plan: picked from the palette by the plan's id, so a plan
 *   keeps its color across sessions and devices. Two plans can share one.
 *
 * @param planId the plan's id
 * @param isOwnPlan true for the plan about the user themselves
 */
export function getPlanAccent(planId: string, isOwnPlan: boolean): PlanAccent {
  if (isOwnPlan) return OWN_PLAN_ACCENT;
  return PLAN_ACCENT_PALETTE[hashString(planId) % PLAN_ACCENT_PALETTE.length];
}

/** The accent of a plan the user owns. */
export function getOwnedPlanAccent(plan: Plan): PlanAccent {
  return getPlanAccent(plan.id, plan.planType === "self");
}

/** The accent of a plan shared with the user (never sage). */
export function getSharedPlanAccent(sharedPlan: SharedPlan): PlanAccent {
  return getPlanAccent(sharedPlan.planId, false);
}

/**
 * The letter on a plan's chip: the first letter of a name, uppercased.
 * @returns "" when there is no name, so the chip can show an icon instead
 */
export function getInitial(name: string | null | undefined): string {
  const first = Array.from(name?.trim() ?? "")[0];
  return first ? first.toUpperCase() : "";
}
