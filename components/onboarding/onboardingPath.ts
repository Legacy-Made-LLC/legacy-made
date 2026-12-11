/**
 * Onboarding paths
 *
 * "What brought you here?" sends a new user down one of three paths:
 * - "self": planning for myself
 * - "other": helping someone else (one more screen, "About them")
 * - "invited": came to accept an invitation (account creation only)
 *
 * This module holds what follows from that choice: the screens on each path,
 * the progress dots, the "About them" answers and the plan to ask for after
 * sign-in. Free of React so it can be unit tested.
 */

import type { PlanRelationship } from "@/api/types";
import type {
  LeadChoice,
  PendingContact,
  PlanIntent,
  PlanningFor,
} from "@/data/OnboardingContext";
import {
  PLAN_FIELD_MAX_LENGTHS,
  tidyDisplayName,
  validateDisplayName,
} from "@/lib/planSubject";

/** Route names under app/(onboarding) that show progress dots. */
export type OnboardingScreen =
  | "who-for"
  | "about-them"
  | "scattered"
  | "pillars"
  | "security"
  | "contact-intro"
  | "contact-form"
  | "success"
  | "account-creation"
  | "verify-otp";

/**
 * The screens on each path, in order. The intro is a cover page with no dots,
 * so the first dot belongs to "What brought you here?".
 */
export const ONBOARDING_SCREENS: Record<
  PlanningFor,
  readonly OnboardingScreen[]
> = {
  self: [
    "who-for",
    "scattered",
    "pillars",
    "security",
    "contact-intro",
    "contact-form",
    "success",
    "account-creation",
    "verify-otp",
  ],
  other: [
    "who-for",
    "about-them",
    "scattered",
    "pillars",
    "security",
    "contact-intro",
    "contact-form",
    "success",
    "account-creation",
    "verify-otp",
  ],
  invited: ["who-for", "account-creation", "verify-otp"],
};

/** Path whose dots are shown before the user has chosen one. */
const DEFAULT_PATH: PlanningFor = "self";

/** Path that includes every screen, for a screen the chosen path lacks. */
const LONGEST_PATH: PlanningFor = "other";

export interface OnboardingProgress {
  /** How many dots are filled; the last filled dot is this screen. 1-based. */
  currentStep: number;
  /** How many dots there are */
  totalSteps: number;
}

/**
 * Progress dots for a screen.
 *
 * @param planningFor the chosen path, or null before "What brought you here?"
 *   is answered (the self path's count is shown until then)
 * @param screen the screen being shown
 * @returns the screen's 1-based position on the path and the path's length
 */
export function getOnboardingProgress(
  planningFor: PlanningFor | null,
  screen: OnboardingScreen,
): OnboardingProgress {
  const chosenPath = ONBOARDING_SCREENS[planningFor ?? DEFAULT_PATH];

  // A screen that isn't on the chosen path (shouldn't happen) is counted on
  // the path that has every screen.
  const screens = chosenPath.includes(screen)
    ? chosenPath
    : ONBOARDING_SCREENS[LONGEST_PATH];

  return {
    currentStep: screens.indexOf(screen) + 1,
    totalSteps: screens.length,
  };
}

/**
 * Relationship choices on "About them", in display order. The labels are the
 * everyday words a caregiver would use, not the ones on the plan details form.
 */
export const SUBJECT_RELATIONSHIP_OPTIONS: readonly {
  value: PlanRelationship;
  label: string;
}[] = [
  { value: "mother", label: "Mom" },
  { value: "father", label: "Dad" },
  { value: "spouse_partner", label: "Spouse or partner" },
  { value: "grandparent", label: "Grandparent" },
  { value: "other", label: "Other" },
];

/** Longest first name the "About them" field accepts. */
export const SUBJECT_FIRST_NAME_MAX_LENGTH = PLAN_FIELD_MAX_LENGTHS.firstName;

/**
 * Check the first name typed on "About them" against the rules the API
 * applies when the plan is created.
 *
 * @param value the typed text; blank passes (the Continue button covers
 *   "required")
 * @returns a message to show under the field, or undefined when fine
 */
export function validateSubjectFirstName(value: string): string | undefined {
  return validateDisplayName(value, SUBJECT_FIRST_NAME_MAX_LENGTH);
}

/** What the "About them" screen collects. */
export interface AboutThemAnswers {
  subjectFirstName: string;
  /** "" until one is chosen */
  subjectRelationship: PlanRelationship | "";
}

/** True when "About them" has a usable first name and a relationship. */
export function isAboutThemComplete(answers: AboutThemAnswers): boolean {
  const firstName = answers.subjectFirstName.trim();
  return (
    firstName.length > 0 &&
    validateSubjectFirstName(firstName) === undefined &&
    answers.subjectRelationship !== ""
  );
}

/**
 * The plan to ask for after sign-in, from the onboarding answers.
 *
 * @param answers the chosen path and, for "other", the "About them" answers
 * @returns null when no path was chosen, or when the "other" path is missing
 *   a usable name or relationship (the user then chooses inside the app)
 */
export function buildPlanIntent(
  answers: { planningFor: PlanningFor | null } & AboutThemAnswers,
): PlanIntent | null {
  switch (answers.planningFor) {
    case null:
      return null;
    case "self":
      return { planningFor: "self" };
    case "invited":
      return { planningFor: "invited" };
    case "other": {
      if (!isAboutThemComplete(answers) || answers.subjectRelationship === "") {
        return null;
      }
      return {
        planningFor: "other",
        forName: tidyDisplayName(answers.subjectFirstName),
        forRelationship: answers.subjectRelationship,
      };
    }
  }
}

/** Who the person named on the contact form is. */
export type ContactRole = "lead" | "backup";

/**
 * Whether the contact form asks for the person who takes the lead or for a
 * backup. A backup is asked for only when a caregiver said "That's me".
 */
export function getContactRole(
  planningFor: PlanningFor | null,
  leadChoice: LeadChoice | null,
): ContactRole {
  return planningFor === "other" && leadChoice === "me" ? "backup" : "lead";
}

/** What the contact step collects. Blank strings when it was skipped. */
export interface ContactAnswers {
  contactFirstName: string;
  contactLastName: string;
  contactRelationship: string;
  contactPhone: string;
  contactEmail: string;
}

/**
 * The contact to save on the plan onboarding creates, from the onboarding
 * answers.
 *
 * @param answers the chosen path, a caregiver's "Who takes the lead?" answer
 *   and what was typed on the contact form
 * @returns null when no path was chosen, for an invited person (they get no
 *   plan to put a contact on), or when the contact has no first or last name
 */
export function buildPendingContact(
  answers: {
    planningFor: PlanningFor | null;
    leadChoice: LeadChoice | null;
  } & ContactAnswers,
): PendingContact | null {
  if (answers.planningFor === null || answers.planningFor === "invited") {
    return null;
  }
  const firstName = answers.contactFirstName.trim();
  const lastName = answers.contactLastName.trim();
  if (!firstName || !lastName) return null;

  return {
    role: getContactRole(answers.planningFor, answers.leadChoice),
    firstName,
    lastName,
    relationship: answers.contactRelationship.trim(),
    phone: answers.contactPhone.trim() || undefined,
    email: answers.contactEmail.trim() || undefined,
  };
}
