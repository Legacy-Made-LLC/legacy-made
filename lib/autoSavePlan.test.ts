import { isSaveForAnotherPlan } from "./autoSavePlan";

describe("isSaveForAnotherPlan", () => {
  it("lets a save through while the form's plan is still on screen", () => {
    expect(isSaveForAnotherPlan("plan-a", "plan-a")).toBe(false);
  });

  it("drops a save once another plan is on screen", () => {
    expect(isSaveForAnotherPlan("plan-a", "plan-b")).toBe(true);
  });

  it.each([null, undefined])(
    "drops a save when no plan is on screen any more (%s)",
    (currentPlanId) => {
      expect(isSaveForAnotherPlan("plan-a", currentPlanId)).toBe(true);
    },
  );

  it.each([null, undefined])(
    "drops nothing for a form that was opened before a plan was known (%s)",
    (openedForPlanId) => {
      expect(isSaveForAnotherPlan(openedForPlanId, "plan-a")).toBe(false);
    },
  );
});
