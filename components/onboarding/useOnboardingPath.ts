/**
 * Hooks that read the path chosen on "What brought you here?" from the
 * onboarding context, for wording and progress dots.
 */

import { useMemo } from "react";

import { useOnboardingContext } from "@/data/OnboardingContext";

import {
  getOnboardingAudience,
  type OnboardingAudience,
} from "./onboardingCopy";
import {
  getOnboardingProgress,
  type OnboardingProgress,
  type OnboardingScreen,
} from "./onboardingPath";

/** Who the current screen's wording is written for. */
export function useOnboardingAudience(): OnboardingAudience {
  const { planningFor, subjectFirstName } = useOnboardingContext();
  return useMemo(
    () => getOnboardingAudience(planningFor, subjectFirstName),
    [planningFor, subjectFirstName],
  );
}

/** Progress dots for a screen on the chosen path. */
export function useOnboardingProgress(
  screen: OnboardingScreen,
): OnboardingProgress {
  const { planningFor } = useOnboardingContext();
  return useMemo(
    () => getOnboardingProgress(planningFor, screen),
    [planningFor, screen],
  );
}
