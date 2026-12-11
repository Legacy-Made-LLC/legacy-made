/**
 * Keeping an autosave in the plan its form was opened for.
 *
 * A form's save callbacks write to whichever plan is on screen when they
 * run, and encrypt with that plan's key. An autosave runs a moment after
 * the last keystroke, or when the form closes. If the plan on screen has
 * changed by then, the text would be saved to the other plan, so the save
 * is dropped instead.
 */

/**
 * Shown when a save was dropped because the plan changed: on the form, and
 * in a toast, since a plan switch closes the form.
 */
export const SAVE_FOR_ANOTHER_PLAN_MESSAGE =
  "Your last change wasn\u2019t saved: another plan was opened first.";

/**
 * Whether a save must be dropped because the plan on screen is no longer
 * the one the form was opened for.
 *
 * @param openedForPlanId the plan the form was opened for; empty while no
 *   plan was known, in which case nothing is dropped
 * @param currentPlanId the plan on screen now; empty when there is none
 * @returns true when the save would go to another plan, or to none
 */
export function isSaveForAnotherPlan(
  openedForPlanId: string | null | undefined,
  currentPlanId: string | null | undefined,
): boolean {
  return Boolean(openedForPlanId) && openedForPlanId !== currentPlanId;
}
