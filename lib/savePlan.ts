/**
 * Keeps a save in the plan it was started for.
 *
 * A failed save is tried again later, and each try reads whichever plan is
 * on screen by then. If the user switched plans in between, the retry would
 * create their content in the other plan. The first try records its plan
 * here; a later try for another plan is refused.
 */

/** The plan each save was started for, by the save's own variables object. */
const planOfSave = new WeakMap<object, string>();

/** Thrown by a retry that would run against a different plan. */
export class PlanChangedError extends Error {
  /** The plan the save was started for, where its optimistic update lives. */
  readonly startedForPlanId: string;

  constructor(startedForPlanId: string) {
    super("Another plan was opened before the save ran");
    this.name = "PlanChangedError";
    this.startedForPlanId = startedForPlanId;
  }
}

/**
 * Call at the start of every attempt of a save.
 *
 * @param saveVariables - The object passed to `mutate`. The same object comes
 *   back on every retry of that save, which is how attempts are matched.
 * @param planId - The plan on screen for this attempt.
 * @throws PlanChangedError when an earlier attempt of this save ran for
 *   another plan.
 */
export function keepSaveInItsPlan(saveVariables: object, planId: string): void {
  const startedFor = planOfSave.get(saveVariables);
  if (startedFor === undefined) {
    planOfSave.set(saveVariables, planId);
    return;
  }
  if (startedFor !== planId) throw new PlanChangedError(startedFor);
}
