/**
 * Plan subject form logic
 *
 * The person a managed plan is for, as typed into PlanSubjectForm: the field
 * values, their validation, and the API payload. Free of React so it can be
 * unit tested and reused by onboarding.
 *
 * The rules mirror the API's (plans/dto/create-plan.dto.ts), so the form
 * catches what the API would reject.
 */

import type { Plan, PlanRelationship, PlanSubjectInput } from "@/api/types";

/** What the form holds. Every field is a string so inputs stay controlled. */
export interface PlanSubjectValues {
  firstName: string;
  lastName: string;
  /** What the user calls the person ("Mom") */
  calledName: string;
  /** "" until one is chosen */
  relationship: PlanRelationship | "";
  email: string;
}

export type PlanSubjectField = keyof PlanSubjectValues;

/** One message per field that needs attention. */
export type PlanSubjectErrors = Partial<Record<PlanSubjectField, string>>;

export const EMPTY_PLAN_SUBJECT: PlanSubjectValues = {
  firstName: "",
  lastName: "",
  calledName: "",
  relationship: "",
  email: "",
};

/** Longest value the API accepts for each text field, after trimming. */
export const PLAN_FIELD_MAX_LENGTHS = {
  firstName: 60,
  lastName: 60,
  calledName: 40,
  nickname: 60,
  email: 254,
} as const;

/** Relationship choices in display order, with the label shown for each. */
export const PLAN_RELATIONSHIP_OPTIONS: readonly {
  value: PlanRelationship;
  label: string;
}[] = [
  { value: "mother", label: "Mother" },
  { value: "father", label: "Father" },
  { value: "spouse_partner", label: "Spouse or partner" },
  { value: "grandparent", label: "Grandparent" },
  { value: "other", label: "Someone else" },
];

/** Narrow a string (e.g. from a picker) to a relationship value. */
export function isPlanRelationship(value: string): value is PlanRelationship {
  return PLAN_RELATIONSHIP_OPTIONS.some((option) => option.value === value);
}

/** The label for a stored relationship, or null when none is set. */
export function getRelationshipLabel(
  relationship: PlanRelationship | null | undefined,
): string | null {
  return (
    PLAN_RELATIONSHIP_OPTIONS.find((option) => option.value === relationship)
      ?.label ?? null
  );
}

/** An example for the "What do you call them?" field that fits the relationship. */
export function calledNameExample(relationship: PlanRelationship | ""): string {
  switch (relationship) {
    case "father":
      return "Dad";
    case "grandparent":
      return "Grandma";
    case "spouse_partner":
    case "other":
      return "a first name or nickname";
    default:
      return "Mom";
  }
}

/** Placeholder for the "What do you call them?" field. */
export function calledNamePlaceholder(
  relationship: PlanRelationship | "",
): string {
  switch (relationship) {
    case "spouse_partner":
    case "other":
      return "A first name or nickname";
    default:
      return `e.g., ${calledNameExample(relationship)}`;
  }
}

/**
 * Name rules. They mirror the API's (src/plans/dto/create-plan.dto.ts in
 * legacy-made-api), so a name the form accepts isn't refused on save. Keep
 * the two in step.
 */

/**
 * The flags of England, Scotland and Wales: the black flag emoji, a run of
 * tag characters and the cancel tag. Tag characters are invisible, so they
 * are allowed only in this shape.
 */
const FLAG_TAG_SEQUENCE = /\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F}/gu;

/**
 * Characters a name can't contain:
 * - control characters: line breaks, tabs, NUL, escape
 * - the line and paragraph separators
 * - format characters that hide or reorder text: zero-width space, bidi
 *   marks and overrides, word joiner, byte order mark, tag characters
 *   outside a flag
 * - letters and symbols that render as blank: the Hangul fillers and the
 *   blank Braille pattern
 *
 * Allowed format characters: the zero-width non-joiner and joiner, which
 * Persian and Indic names and joined emoji need.
 */
const FORBIDDEN_NAME_CHARACTER =
  /[\p{Cc}\u2028\u2029\u115F\u1160\u3164\uFFA0\u2800]|(?![\u200C\u200D])\p{Cf}/u;

/** A name needs something to look at: a letter, number, symbol or mark. */
const VISIBLE_CHARACTER = /[\p{L}\p{N}\p{S}\p{P}]/u;

/** Invisible characters allowed in names. Removed before looking for a link. */
const INVISIBLE_ALLOWED = /[\u200C\u200D\u{E0020}-\u{E007F}]/gu;

/**
 * Signs of a link, in any letter case:
 * - a URL scheme: "://", or "http:", "mailto:", "tel:" and the like
 * - a host that starts with "www."
 * - an email address: "sam@example.org"
 * - a host with a path: "example.dev/login"
 * - a bare domain with a common ending: "example.com"
 *
 * Not links: "Awww. Grandma", "St. John", "Dr.Coleman", "N.Comăneci" and
 * "T.Ly" (endings that are also surnames are left out).
 */
const LINK_PARTS = [
  /:\/\//,
  /\b(?:https?|mailto|ftp|tel|sms|javascript|data|file):/,
  /\bwww\./,
  /[^\s@]@[^\s@]+\.[^\s@]/,
  /[\p{L}\p{N}]\.[\p{L}\p{N}-]+\/\S/u,
  /[\p{L}\p{N}]\.(?:com|net|org|info|biz|xyz|app|link|site|online|io|shop)(?!\p{L})/u,
];
const LINK_MARKER = new RegExp(
  LINK_PARTS.map((part) => part.source).join("|"),
  "iu",
);

/** True when a trimmed name contains a character names can't have. */
function hasForbiddenNameCharacter(value: string): boolean {
  return FORBIDDEN_NAME_CHARACTER.test(
    value.replace(FLAG_TAG_SEQUENCE, "\u{1F3F4}"),
  );
}

/**
 * True when a name reads as a link. Checked on a plain form of the name:
 * compatibility characters folded (a full-width period becomes ".") and the
 * allowed invisible characters removed.
 */
function looksLikeLink(value: string): boolean {
  return LINK_MARKER.test(
    value.normalize("NFKC").replace(INVISIBLE_ALLOWED, ""),
  );
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Check a name the user typed: a person's name or a plan's nickname.
 * These names appear in emails to other people, so they must be one line of
 * visible text that isn't a link.
 *
 * @param value the typed text; blank passes (check "required" separately)
 * @param maxLength longest length allowed, counted the way the name is
 *   stored: trimmed, with runs of spaces as one space
 * @returns a message to show under the field, or undefined when fine
 */
export function validateDisplayName(
  value: string,
  maxLength: number,
): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (hasForbiddenNameCharacter(trimmed)) {
    return "This can’t include line breaks or hidden characters.";
  }
  const stored = tidyDisplayName(trimmed);
  if (stored.length > maxLength) {
    return `Please keep this to ${maxLength} characters or fewer.`;
  }
  if (!VISIBLE_CHARACTER.test(stored)) {
    return "This needs at least one letter, number or symbol.";
  }
  if (looksLikeLink(stored)) {
    return "This can’t include a web address.";
  }
  return undefined;
}

/**
 * Validate the whole form.
 * - First name is required; everything else may be left blank.
 * - Names follow validateDisplayName; the email must look like one.
 *
 * @returns an entry for each field that needs attention; empty when valid
 */
export function validatePlanSubject(
  values: PlanSubjectValues,
): PlanSubjectErrors {
  const errors: PlanSubjectErrors = {};

  const firstNameError = values.firstName.trim()
    ? validateDisplayName(values.firstName, PLAN_FIELD_MAX_LENGTHS.firstName)
    : "Please add their first name.";
  if (firstNameError) errors.firstName = firstNameError;

  const lastNameError = validateDisplayName(
    values.lastName,
    PLAN_FIELD_MAX_LENGTHS.lastName,
  );
  if (lastNameError) errors.lastName = lastNameError;

  const calledNameError = validateDisplayName(
    values.calledName,
    PLAN_FIELD_MAX_LENGTHS.calledName,
  );
  if (calledNameError) errors.calledName = calledNameError;

  const email = values.email.trim();
  if (
    email &&
    (!EMAIL_PATTERN.test(email) || email.length > PLAN_FIELD_MAX_LENGTHS.email)
  ) {
    errors.email =
      "That email doesn’t look right. You can also leave it blank.";
  }

  return errors;
}

/** True when validation found nothing to fix. */
export function isPlanSubjectValid(errors: PlanSubjectErrors): boolean {
  return Object.keys(errors).length === 0;
}

/**
 * Tidy a typed name the way the API stores it: trimmed, with a run of
 * spaces inside it as one space.
 */
export function tidyDisplayName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

/**
 * Turn valid form values into the API's shape.
 * Text is tidied; a blank optional field is sent as null, which also clears
 * it when editing.
 */
export function toPlanSubjectInput(
  values: PlanSubjectValues,
): PlanSubjectInput {
  return {
    forName: tidyDisplayName(values.firstName),
    forLastName: tidyDisplayName(values.lastName) || null,
    forCalledName: tidyDisplayName(values.calledName) || null,
    forRelationship: values.relationship || null,
    forEmail: values.email.trim() || null,
  };
}

/** Form values for editing the person an existing plan is for. */
export function planSubjectValuesFrom(plan: Plan): PlanSubjectValues {
  return {
    firstName: plan.forName ?? "",
    lastName: plan.forLastName ?? "",
    calledName: plan.forCalledName ?? "",
    relationship: plan.forRelationship ?? "",
    email: plan.forEmail ?? "",
  };
}

/**
 * A short line about who a managed plan is for, shown under the plan's name:
 * "Linda Ray · Mother".
 *
 * - The name is left out when the plan's name already says it ("Linda's
 *   plan" with no last name and no nickname).
 * - The relationship is added when one is set.
 *
 * @returns null for the user's own plan, or when there is nothing to add
 */
export function describePlanSubject(plan: Plan): string | null {
  if (plan.planType !== "dependent") return null;

  const firstName = plan.forName?.trim() ?? "";
  const lastName = plan.forLastName?.trim() ?? "";
  const fullName = [firstName, lastName].filter(Boolean).join(" ");
  const nameAddsSomething = Boolean(lastName || plan.nickname?.trim());

  const parts = [
    nameAddsSomething ? fullName : "",
    getRelationshipLabel(plan.forRelationship) ?? "",
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" \u00B7 ") : null;
}
