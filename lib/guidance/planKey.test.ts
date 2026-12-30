import { canReadPlanOnScreen } from "./planKey";

const open = { isReady: true, isActivePlanReady: true, activeDEK: {} };

describe("canReadPlanOnScreen", () => {
  it("lets an invited helper with no plan of their own see cards", () => {
    expect(canReadPlanOnScreen({ ...open, isReady: false })).toBe(true);
  });

  it("waits for the key of the plan on screen, not the person's own", () => {
    expect(canReadPlanOnScreen({ ...open, isActivePlanReady: false })).toBe(
      false,
    );
    expect(canReadPlanOnScreen({ ...open, activeDEK: null })).toBe(false);
  });

  it("is false without encryption", () => {
    expect(canReadPlanOnScreen(null)).toBe(false);
  });
});
