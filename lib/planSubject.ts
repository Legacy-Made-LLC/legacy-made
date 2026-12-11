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

import { ApiClientError } from "@/api/errors";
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

/** Region codes of the flags written with tag characters. */
const TAG_FLAG_REGIONS = ["gbeng", "gbsct", "gbwls"];

/**
 * A region code as tag characters: each ASCII character moved up to the tag
 * block (U+E0000 + its code).
 */
const asTagCharacters = (regionCode: string) =>
  [...regionCode]
    .map((char) => String.fromCodePoint(0xe0000 + char.charCodeAt(0)))
    .join("");

/**
 * The flags of England, Scotland and Wales: the black flag emoji, the region
 * code in tag characters, and the cancel tag. Tag characters are invisible,
 * so they are allowed only in these three sequences.
 */
const FLAG_TAG_SOURCE = `\u{1F3F4}(?:${TAG_FLAG_REGIONS.map(asTagCharacters).join("|")})\u{E007F}`;

/**
 * Characters a name can't contain. The API refuses them; the app takes them
 * out of what was typed or pasted (see tidyDisplayName), since nobody can
 * see them to fix them.
 * - control characters: line breaks, tabs, NUL, escape
 * - the line and paragraph separators
 * - format characters that hide or reorder text: zero-width space, bidi
 *   marks and overrides, word joiner, byte order mark, soft hyphen, tag
 *   characters outside a flag
 * - letters and symbols that render as blank: the Hangul fillers and the
 *   blank Braille pattern
 *
 * Allowed format characters: the zero-width non-joiner and joiner, which
 * Persian and Indic names and joined emoji need.
 */
const FORBIDDEN_NAME_CHARACTER =
  /[\p{Cc}\u2028\u2029\u115F\u1160\u3164\uFFA0\u2800]|(?![\u200C\u200D])\p{Cf}/u;

/**
 * The forbidden characters that stand for a gap between words: control
 * characters (line breaks, tabs) and the line and paragraph separators.
 * tidyDisplayName turns these into a space; the rest are removed.
 */
const GAP_CHARACTER = /[\p{Cc}\u2028\u2029]/u;

/** One pass over a name: a whole flag (kept) or one forbidden character. */
const FLAG_OR_FORBIDDEN = new RegExp(
  `(${FLAG_TAG_SOURCE})|${FORBIDDEN_NAME_CHARACTER.source}`,
  "gu",
);

/** A name needs something to look at: a letter, number, symbol or punctuation. */
const VISIBLE_CHARACTER = /[\p{L}\p{N}\p{S}\p{P}]/u;

/**
 * Allowed characters that show nothing by themselves: the joiners and the
 * variation selectors. With spaces, they are all that can be left of a name
 * nobody can see (see isBlankName).
 */
const SHOWS_NOTHING = /[\s\u200C\u200D\uFE00-\uFE0F]/gu;

/** Invisible characters allowed in names. Removed before looking for a link. */
const INVISIBLE_ALLOWED = /[\u200C\u200D\u{E0020}-\u{E007F}]/gu;

/** Titles and suffixes written with a period: "Dr.Ly" is a name. */
const TITLES = "dr|mr|mrs|ms|mx|jr|sr|st|prof|rev";

/** Domain endings that are links even after one character: "x.com". */
const CLASSIC_ENDINGS = "com|net|org|info|biz|xyz";

/**
 * Domain endings that are also surnames or ordinary words, so they count
 * only after two or more characters: "bit.ly" is a link, "T.Ly" is a name.
 */
const SHORT_ENDINGS =
  "co|ly|me|io|ru|cn|cc|tv|gl|uk|us|top|app|dev|pro|vip|zip|link|site|shop|club|online";

/**
 * Signs of a link, in any letter case. Keep in step with LINK_PARTS in the
 * API's create-plan.dto.ts, which has the full list of trade-offs.
 * - a URL scheme: "://", or "http:", "mailto:", "tel:" and the like, with
 *   something right after the colon
 * - a host that starts with "www."
 * - an email address: "sam@example.org"
 * - a host followed by a path, query, fragment, or port and path:
 *   "example.de/login", "example.de?x=1" (the last label ends in two or more
 *   letters). The same after an IPv4 address: "1.2.3.4/x"
 * - a host whose last label is punycode: "example.xn--p1ai"
 * - a bare domain with a classic ending: "example.com", "x.com"
 * - a bare domain with one of SHORT_ENDINGS after two or more characters:
 *   "bit.ly", "example.co", "example.dev"
 *
 * Not links:
 * - "Awww. Grandma", "St. John", "Dr.Coleman", "N.Comăneci"
 * - "T.Ly", "J.Co", "A.Ru", "D.Link": an initial and a surname that is also
 *   a domain ending
 * - "Dr.Ly", "Mrs.Co": a title and such a surname
 * - "Tel: Oma": a word and a colon, then a space
 * - "Mom 3.5/5", "Jan.1/2026": numbers around a slash
 */
const LINK_PARTS = [
  /:\/\//,
  /\b(?:https?|mailto|ftp|tel|sms|javascript|data|file|skype|sip|facetime|callto|geo|magnet):\S/,
  /\bwww\./,
  /[^\s@]@[^\s@]+\.[^\s@]/,
  /[\p{L}\p{N}]\.[\p{L}\p{N}-]*\p{L}{2}(?:[/?#]\S|:\d{1,5}\/)/u,
  /[\p{L}\p{N}]\.xn--[\p{L}\p{N}]/u,
  /\b\d{1,3}(?:\.\d{1,3}){3}(?:[/?#]\S|:\d{1,5}\/)/,
  new RegExp(`[\\p{L}\\p{N}]\\.(?:${CLASSIC_ENDINGS})(?!\\p{L})`, "u"),
  // A whole label of two or more characters that isn't a title, then the
  // ending. The label starts at the start of the name or after a character
  // that can't be part of one.
  new RegExp(
    `(?:^|[^\\p{L}\\p{N}-])(?!(?:${TITLES})\\.)[\\p{L}\\p{N}-]{2,}\\.(?:${SHORT_ENDINGS})(?!\\p{L})`,
    "u",
  ),
];
const LINK_MARKER = new RegExp(
  LINK_PARTS.map((part) => part.source).join("|"),
  "iu",
);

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

/**
 * The API's email check (Zod 4's default pattern, copied from
 * zod/v4/core/regexes.js at 4.3.5), so an address the form accepts isn't
 * refused on save.
 */
const EMAIL_PATTERN =
  /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

/**
 * Check a name the user typed: a person's name or a plan's nickname.
 * These names appear in emails to other people, so they must be one line of
 * visible text that isn't a link.
 *
 * Checked on the name as it will be saved (tidyDisplayName), so hidden
 * characters that came along with pasted text don't count against it.
 *
 * @param value the typed text; blank passes (check "required" separately)
 * @param maxLength longest length allowed, counted the way the name is
 *   stored
 * @returns a message to show under the field, or undefined when fine
 */
export function validateDisplayName(
  value: string,
  maxLength: number,
): string | undefined {
  if (!value.trim()) return undefined;
  const stored = tidyDisplayName(value);
  if (stored.length > maxLength) {
    return `Please keep this to ${maxLength} characters or fewer.`;
  }
  if (!VISIBLE_CHARACTER.test(stored)) {
    return "This needs at least one letter, number or symbol.";
  }
  if (looksLikeLink(stored)) {
    // One sentence for every shape that is refused ("www.Grandma",
    // "tel:5551234", "x.com"): no single edit fixes them all.
    return "This looks like a web link or an email address. Please write it a different way.";
  }
  return undefined;
}

/**
 * True when a typed name has nothing to see: empty, only spaces, or only
 * characters that show nothing (a pasted zero-width space, a lone joiner).
 * A field like this looks empty, so it is treated as empty.
 *
 * @param value the text as typed or pasted
 */
export function isBlankName(value: string): boolean {
  return tidyDisplayName(value).replace(SHOWS_NOTHING, "") === "";
}

/**
 * Check a name the user may leave out. Like validateDisplayName, but a field
 * that only holds invisible characters counts as blank instead of failing.
 *
 * @param value the typed text
 * @param maxLength longest length allowed, counted the way the name is
 *   stored
 * @returns a message to show under the field, or undefined when fine
 */
export function validateOptionalName(
  value: string,
  maxLength: number,
): string | undefined {
  return isBlankName(value) ? undefined : validateDisplayName(value, maxLength);
}

/**
 * Tidy an optional name into what is saved.
 *
 * @param value the text as typed or pasted
 * @returns the name to send, or null when there is nothing to see (null
 *   also clears a saved value)
 */
export function tidyOptionalName(value: string): string | null {
  return isBlankName(value) ? null : tidyDisplayName(value);
}

/**
 * Shown under the "Their email" field when it holds the signed-in user's
 * own address. "This" is the field the message sits under.
 */
export const OWN_EMAIL_MESSAGE =
  "That’s your own email. You can leave this blank if they don’t have one.";

/**
 * The same point for the notice at the bottom of the form, shown when the
 * API is the one to refuse the address. Away from the field, it names it.
 */
export const OWN_EMAIL_REFUSED_MESSAGE =
  "Their email is the same as yours. You can leave it blank if they don’t have one.";

/**
 * How the API's refusal of the user's own email starts (assertNotOwnEmail in
 * the API's plans.service.ts: "That's your own email. Leave it blank if they
 * don't have one."). Either kind of apostrophe matches.
 */
const API_OWN_EMAIL_REFUSAL = /^That['’]s your own email\b/;

/**
 * True when the API refused a plan because "their email" is the user's own.
 * The form catches this itself when it knows the user's email; the API's
 * answer covers the times it doesn't (no email from the sign-in provider,
 * or one that differs from the API's).
 * @param error what the save threw
 */
export function isOwnEmailRefusal(error: unknown): boolean {
  return (
    error instanceof ApiClientError &&
    error.statusCode === 400 &&
    API_OWN_EMAIL_REFUSAL.test(error.message)
  );
}

/**
 * Validate the whole form.
 * - First name is required; everything else may be left blank.
 * - Names follow validateDisplayName; the email must look like one.
 * - The email can't be the signed-in user's own: people type theirs when
 *   the person they help has none, and the API refuses it.
 *
 * @param values what the form holds
 * @param ownEmail the signed-in user's email, compared without regard to
 *   letter case or surrounding spaces; leave out when not known
 * @returns an entry for each field that needs attention; empty when valid
 */
export function validatePlanSubject(
  values: PlanSubjectValues,
  ownEmail?: string | null,
): PlanSubjectErrors {
  const errors: PlanSubjectErrors = {};

  const firstNameError = isBlankName(values.firstName)
    ? "Please add their first name."
    : validateDisplayName(values.firstName, PLAN_FIELD_MAX_LENGTHS.firstName);
  if (firstNameError) errors.firstName = firstNameError;

  const lastNameError = validateOptionalName(
    values.lastName,
    PLAN_FIELD_MAX_LENGTHS.lastName,
  );
  if (lastNameError) errors.lastName = lastNameError;

  const calledNameError = validateOptionalName(
    values.calledName,
    PLAN_FIELD_MAX_LENGTHS.calledName,
  );
  if (calledNameError) errors.calledName = calledNameError;

  const email = values.email.trim();
  const ownEmailTidied = ownEmail?.trim().toLowerCase();
  if (
    email &&
    (!EMAIL_PATTERN.test(email) || email.length > PLAN_FIELD_MAX_LENGTHS.email)
  ) {
    errors.email =
      "That email doesn’t look right. You can also leave it blank.";
  } else if (
    email &&
    ownEmailTidied &&
    email.toLowerCase() === ownEmailTidied
  ) {
    errors.email = OWN_EMAIL_MESSAGE;
  }

  return errors;
}

/**
 * What to say when a device whose key the server deactivated (it was
 * reported lost from another device) tries to add a plan.
 * - Signing out and back in doesn't bring the device back.
 * - My Devices does: on a deactivated device it offers "Set Up This Device
 *   Again", which opens the recovery choices (app/settings/devices.tsx).
 */
export const DEVICE_REMOVED_MESSAGE =
  "This device was deactivated, so it can’t add a plan. To set it up again, open the menu and choose My Devices.";

/**
 * True when a save failed because the server deactivated this device's key.
 * @param error what the save threw
 */
export function isDeviceRemovedError(error: unknown): boolean {
  // Matched by name: importing the class would pull the native crypto
  // modules into this file.
  return error instanceof Error && error.name === "DeviceKeyRevokedError";
}

/**
 * What to say when saving a plan's details fails.
 *
 * - A deactivated device can't add a plan until it is set up again.
 * - The API refused "their email" as the user's own: what the form says
 *   when it catches that itself, worded to name the field, since this
 *   message isn't shown under it.
 * - A 400 means the API refused something in the form that the checks here
 *   let through, so trying again unchanged won't help. The wording names no
 *   field: the form may hold only a plan name.
 * - Anything else is treated as a passing problem.
 *
 * @param error what the save threw
 * @param fallback the "try again in a moment" message for this screen
 */
export function planDetailsErrorMessage(
  error: unknown,
  fallback: string,
): string {
  if (isDeviceRemovedError(error)) return DEVICE_REMOVED_MESSAGE;
  if (isOwnEmailRefusal(error)) return OWN_EMAIL_REFUSED_MESSAGE;
  const wasRefused =
    error instanceof ApiClientError && error.statusCode === 400;
  return wasRefused
    ? "Something in these details wasn’t accepted. Please check them, then try again."
    : fallback;
}

/** True when validation found nothing to fix. */
export function isPlanSubjectValid(errors: PlanSubjectErrors): boolean {
  return Object.keys(errors).length === 0;
}

/**
 * Tidy a typed name into what is saved.
 *
 * 1. Take out the characters names can't have (FORBIDDEN_NAME_CHARACTER):
 *    a line break or tab becomes a space, the invisible ones are removed.
 *    The three tag-character flags are kept whole.
 * 2. Trim, and store a run of spaces as one space (as the API does).
 *
 * @param value the text as typed or pasted
 * @returns the name to send; may be empty
 */
export function tidyDisplayName(value: string): string {
  return value
    .replace(FLAG_OR_FORBIDDEN, (match: string, flag: string | undefined) => {
      if (flag) return flag;
      return GAP_CHARACTER.test(match) ? " " : "";
    })
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Turn valid form values into the API's shape.
 * Text is tidied; an optional field with nothing to see is sent as null,
 * which also clears it when editing.
 */
export function toPlanSubjectInput(
  values: PlanSubjectValues,
): PlanSubjectInput {
  return {
    forName: tidyDisplayName(values.firstName),
    forLastName: tidyOptionalName(values.lastName),
    forCalledName: tidyOptionalName(values.calledName),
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
