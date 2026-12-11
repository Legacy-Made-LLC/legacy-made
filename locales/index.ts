/**
 * Locales - Main i18n Infrastructure
 *
 * Provides translation loading and type-safe access to translated content.
 */

import {
  caregiverTranslations,
  familyPastTranslations,
  familyTranslations,
  ownerTranslations,
} from "./en";
import { fillSubjectName } from "./subjectName";
import type { FamilyTense, Locale, Perspective, Translations } from "./types";

/**
 * Get translations for a specific locale, perspective, and family tense
 *
 * @param subjectName for the caregiver perspective: what the user calls the
 *   person the plan is about. Ignored by the other perspectives.
 */
export function getTranslations(
  locale: Locale,
  perspective: Perspective,
  familyTense: FamilyTense = "present",
  subjectName: string | null = null,
): Translations {
  // Currently only English is supported
  if (locale !== "en") {
    throw new Error(`Unsupported locale: ${locale}`);
  }

  if (perspective === "owner") {
    return ownerTranslations;
  }

  if (perspective === "caregiver") {
    // Filled section by section: each file has its own apostrophe style.
    return {
      vault: fillSubjectName(caregiverTranslations.vault, subjectName),
      wishes: fillSubjectName(caregiverTranslations.wishes, subjectName),
      legacy: fillSubjectName(caregiverTranslations.legacy, subjectName),
      pages: fillSubjectName(caregiverTranslations.pages, subjectName),
      common: fillSubjectName(caregiverTranslations.common, subjectName),
    };
  }

  return familyTense === "past" ? familyPastTranslations : familyTranslations;
}

/**
 * Get all available locales
 */
export function getAvailableLocales(): Locale[] {
  return ["en"];
}

/**
 * Get all available perspectives
 */
export function getAvailablePerspectives(): Perspective[] {
  return ["owner", "family", "caregiver"];
}

/**
 * Get all available family tenses
 */
export function getAvailableFamilyTenses(): FamilyTense[] {
  return ["present", "past"];
}

// Re-export types for convenience
export type { FamilyTense, Locale, Perspective, Translations } from "./types";
