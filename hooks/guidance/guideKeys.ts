/**
 * Query keys for guided planning.
 *
 * `answers` sits under the plan's progress key and `items` under its own, so
 * nothing here is read or written by the app's existing screens.
 */
export const guideKeys = {
  answers: (planId: string) => ["progress", planId, "lgps-answers"] as const,
  items: (planId: string) => ["lgps", planId, "items"] as const,
  save: (planId: string | null) => ["lgps", planId, "save"] as const,
};
