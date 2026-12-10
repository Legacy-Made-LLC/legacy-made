/**
 * Subject name tokens
 *
 * Wording for a plan the user manages for someone else names that person.
 * The strings carry two tokens, filled in when the plan is opened:
 * - `{name}`   what the user calls the person ("Mom", "Linda")
 * - `{name's}` the possessive ("Mom's", "Linda's")
 */

const NAME_TOKEN = /\{name\}/g;
const POSSESSIVE_TOKEN = /\{name's\}/g;
const ANY_TOKEN = /\{name(?:'s)?\}/g;

const STRAIGHT_APOSTROPHE = "'";
const CURLY_APOSTROPHE = "’";

/** Used when a managed plan has no name for its subject (shouldn't happen). */
const FALLBACK_SUBJECT_NAME = "this person";

/** Text that ends a sentence, so the next word starts a new one. */
const SENTENCE_END = /[.?!]["”’)]?\s+$/;

/** Uppercase the first letter, for a fallback that starts a sentence. */
function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * True when a token at this position opens a sentence.
 *
 * @param text the whole string
 * @param offset index of the token in the string
 */
function startsSentence(text: string, offset: number): boolean {
  return offset === 0 || SENTENCE_END.test(text.slice(0, offset));
}

/**
 * Fill the name tokens in one string.
 *
 * @param subjectName what the user calls the person, or null if unknown
 * @param apostrophe the apostrophe the possessive is written with, to match
 *   the text around it
 */
export function fillSubjectNameInText(
  text: string,
  subjectName: string | null,
  apostrophe: string = CURLY_APOSTROPHE,
): string {
  const givenName = subjectName?.trim();
  if (givenName) {
    // Replacer functions: a "$" in the name must not be read as a
    // replacement pattern ("$&", "$'", "$$").
    return text
      .replace(POSSESSIVE_TOKEN, () => `${givenName}${apostrophe}s`)
      .replace(NAME_TOKEN, () => givenName);
  }

  // No name: "this person", capitalized where it opens a sentence.
  return text.replace(ANY_TOKEN, (token, offset: number) => {
    const name = startsSentence(text, offset)
      ? capitalize(FALLBACK_SUBJECT_NAME)
      : FALLBACK_SUBJECT_NAME;
    return token === "{name}" ? name : `${name}${apostrophe}s`;
  });
}

/**
 * Fill the name tokens in every string of a wording object.
 *
 * Walks plain objects and arrays. A function that builds a string (such as a
 * count label) is wrapped so its result is filled too.
 *
 * The possessive is written with the kind of apostrophe the wording itself
 * uses (curly if any of its strings has one, else straight), so "Mom's"
 * matches the "don't" next to it.
 *
 * @param wording any piece of a translation set, or a form's own text table
 * @param subjectName what the user calls the person, or null if unknown
 * @returns a copy with the same shape
 */
export function fillSubjectName<T>(wording: T, subjectName: string | null): T {
  const apostrophe = usesCurlyApostrophe(wording)
    ? CURLY_APOSTROPHE
    : STRAIGHT_APOSTROPHE;
  return fillValue(wording, subjectName, apostrophe) as T;
}

/** True when any static string in the wording has a curly apostrophe. */
function usesCurlyApostrophe(value: unknown): boolean {
  if (typeof value === "string") return value.includes(CURLY_APOSTROPHE);
  if (Array.isArray(value)) return value.some(usesCurlyApostrophe);
  if (value !== null && typeof value === "object") {
    return Object.values(value).some(usesCurlyApostrophe);
  }
  return false;
}

function fillValue(
  value: unknown,
  subjectName: string | null,
  apostrophe: string,
): unknown {
  if (typeof value === "string") {
    return fillSubjectNameInText(value, subjectName, apostrophe);
  }
  if (Array.isArray(value)) {
    return value.map((item) => fillValue(item, subjectName, apostrophe));
  }
  if (typeof value === "function") {
    return (...args: unknown[]) =>
      fillValue(
        (value as (...a: unknown[]) => unknown)(...args),
        subjectName,
        apostrophe,
      );
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        fillValue(inner, subjectName, apostrophe),
      ]),
    );
  }
  return value;
}
