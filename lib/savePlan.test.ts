import { keepSaveInItsPlan, PlanChangedError } from "./savePlan";

describe("keepSaveInItsPlan", () => {
  it("lets the first attempt and its retries run for the same plan", () => {
    const save = { title: "Bank account" };
    expect(() => keepSaveInItsPlan(save, "own-plan")).not.toThrow();
    expect(() => keepSaveInItsPlan(save, "own-plan")).not.toThrow();
    expect(() => keepSaveInItsPlan(save, "own-plan")).not.toThrow();
  });

  it("refuses a retry after the user switched to another plan", () => {
    const save = { title: "Bank account" };
    keepSaveInItsPlan(save, "own-plan");
    expect(() => keepSaveInItsPlan(save, "shared-plan")).toThrow(
      PlanChangedError,
    );
  });

  it("keeps refusing, and allows the save again back in its own plan", () => {
    const save = { title: "Bank account" };
    keepSaveInItsPlan(save, "shared-plan");
    expect(() => keepSaveInItsPlan(save, "own-plan")).toThrow(PlanChangedError);
    expect(() => keepSaveInItsPlan(save, "own-plan")).toThrow(PlanChangedError);
    expect(() => keepSaveInItsPlan(save, "shared-plan")).not.toThrow();
  });

  it("treats two saves with the same content as separate saves", () => {
    keepSaveInItsPlan({ title: "Bank account" }, "own-plan");
    expect(() =>
      keepSaveInItsPlan({ title: "Bank account" }, "shared-plan"),
    ).not.toThrow();
  });
});
