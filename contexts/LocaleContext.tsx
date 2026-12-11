/**
 * Locale Context - Manages i18n and perspective switching
 *
 * Provides translations and the current perspective throughout the app.
 * Supports family tense (present/past) for when the plan owner is alive vs. has passed.
 *
 * The perspective follows the plan that is open. LocaleProvider sits above
 * the plan data and serves the owner wording (sign-in, onboarding);
 * PlanLocaleProvider sits below it and serves the wording for the open plan.
 */

import React, { createContext, useContext, useMemo, useState } from "react";

import {
  getTranslations,
  type FamilyTense,
  type Locale,
  type Perspective,
  type Translations,
} from "@/locales";
import { fillSubjectName } from "@/locales/subjectName";

interface LocaleContextValue {
  locale: Locale;
  perspective: Perspective;
  familyTense: FamilyTense;
  /**
   * What the user calls the person the open plan is about ("Mom").
   * Set only for the caregiver perspective.
   */
  subjectName: string | null;
  translations: Translations;
  setLocale: (locale: Locale) => void;
  setFamilyTense: (tense: FamilyTense) => void;
}

const LocaleContext = createContext<LocaleContextValue | undefined>(undefined);

interface LocaleProviderProps {
  children: React.ReactNode;
  defaultLocale?: Locale;
  defaultFamilyTense?: FamilyTense;
}

/**
 * Locale Provider - Wraps the app to provide i18n functionality
 */
export function LocaleProvider({
  children,
  defaultLocale = "en",
  defaultFamilyTense = "present",
}: LocaleProviderProps) {
  const [locale, setLocale] = useState<Locale>(defaultLocale);
  const [familyTense, setFamilyTense] = useState<FamilyTense>(defaultFamilyTense);

  const value = useMemo(
    (): LocaleContextValue => ({
      locale,
      perspective: "owner",
      familyTense,
      subjectName: null,
      translations: getTranslations(locale, "owner", familyTense),
      setLocale,
      setFamilyTense,
    }),
    [locale, familyTense],
  );

  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

interface PerspectiveProviderProps {
  children: React.ReactNode;
  perspective: Perspective;
  /** For the caregiver perspective: what the user calls the plan's subject */
  subjectName: string | null;
}

/**
 * Serves the wording for one perspective to everything below it.
 * Must be inside a LocaleProvider. See PlanLocaleProvider for the caller
 * that picks the perspective from the open plan.
 */
export function PerspectiveProvider({
  children,
  perspective,
  subjectName,
}: PerspectiveProviderProps) {
  const base = useContext(LocaleContext);
  if (!base) {
    throw new Error("PerspectiveProvider must be used within a LocaleProvider");
  }
  const { locale, familyTense, setLocale, setFamilyTense } = base;

  const value = useMemo(
    (): LocaleContextValue => ({
      locale,
      perspective,
      familyTense,
      subjectName: perspective === "caregiver" ? subjectName : null,
      translations: getTranslations(
        locale,
        perspective,
        familyTense,
        subjectName,
      ),
      setLocale,
      setFamilyTense,
    }),
    [locale, perspective, familyTense, subjectName, setLocale, setFamilyTense],
  );

  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

/**
 * Hook to access translations and locale settings
 */
export function useTranslations(): Translations {
  const context = useContext(LocaleContext);
  if (!context) {
    throw new Error("useTranslations must be used within a LocaleProvider");
  }
  return context.translations;
}

/**
 * Hook to read the current perspective
 */
export function usePerspective(): {
  perspective: Perspective;
  isOwner: boolean;
  isFamily: boolean;
  /** True when the open plan is one the user manages for someone else */
  isCaregiver: boolean;
  /** What the user calls that person; null outside the caregiver perspective */
  subjectName: string | null;
  familyTense: FamilyTense;
  setFamilyTense: (tense: FamilyTense) => void;
  isFamilyPresent: boolean;
  isFamilyPast: boolean;
} {
  const context = useContext(LocaleContext);
  if (!context) {
    throw new Error("usePerspective must be used within a LocaleProvider");
  }

  const isFamily = context.perspective === "family";

  return {
    perspective: context.perspective,
    isOwner: context.perspective === "owner",
    isFamily,
    isCaregiver: context.perspective === "caregiver",
    subjectName: context.subjectName,
    familyTense: context.familyTense,
    setFamilyTense: context.setFamilyTense,
    isFamilyPresent: isFamily && context.familyTense === "present",
    isFamilyPast: isFamily && context.familyTense === "past",
  };
}

/**
 * Pick a component's own wording for the current perspective.
 *
 * For text that lives next to a form instead of in the locale files. The
 * caregiver entry may use the {name} / {name's} tokens; they are filled with
 * the subject's name here.
 *
 * @param wording one entry per perspective, all the same shape
 */
export function usePerspectiveText<T>(wording: Record<Perspective, T>): T {
  const { perspective, subjectName } = usePerspective();
  return useMemo(
    () =>
      perspective === "caregiver"
        ? fillSubjectName(wording.caregiver, subjectName)
        : wording[perspective],
    [wording, perspective, subjectName],
  );
}

/**
 * Hook to access locale and locale settings
 */
export function useLocale(): {
  locale: Locale;
  setLocale: (locale: Locale) => void;
} {
  const context = useContext(LocaleContext);
  if (!context) {
    throw new Error("useLocale must be used within a LocaleProvider");
  }

  return {
    locale: context.locale,
    setLocale: context.setLocale,
  };
}
