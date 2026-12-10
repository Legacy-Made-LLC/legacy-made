import type { EscrowBackupStatus } from "@/lib/crypto/types";

import {
  applyEscrowChange,
  buildEscrowStatus,
  cannotTurnOnHere,
  describeEscrowCoverage,
  getEscrowPlanStatuses,
  newPlanStartsWithEscrow,
} from "./escrowPlans";

const DEC_1 = "2026-12-01T10:00:00.000Z";
const DEC_5 = "2026-12-05T10:00:00.000Z";
const DEC_9 = "2026-12-09T10:00:00.000Z";

/** A key copy as the server lists it. */
const copy = (
  planId: string,
  dekType: "device" | "contact" | "recovery" | "escrow",
  createdAt = DEC_1,
) => ({ planId, dekType, createdAt });

describe("getEscrowPlanStatuses", () => {
  it("reports each owned plan by its own escrow copy", () => {
    const statuses = getEscrowPlanStatuses(
      ["own", "mom", "sam"],
      [copy("mom", "escrow", DEC_5), copy("own", "escrow", DEC_1)],
    );

    expect(statuses).toEqual([
      { planId: "own", isOn: true, since: DEC_1 },
      { planId: "mom", isOn: true, since: DEC_5 },
      { planId: "sam", isOn: false, since: null },
    ]);
  });

  it("ignores other kinds of copies and plans the user doesn't own", () => {
    const statuses = getEscrowPlanStatuses(
      ["own"],
      [
        copy("own", "device"),
        copy("own", "recovery"),
        copy("someone-else", "escrow"),
      ],
    );

    expect(statuses).toEqual([{ planId: "own", isOn: false, since: null }]);
  });

  it("returns nothing for an account that owns no plan", () => {
    expect(getEscrowPlanStatuses([], [copy("own", "escrow")])).toEqual([]);
  });
});

describe("buildEscrowStatus", () => {
  it("is configured when at least one plan has recovery on", () => {
    const status = buildEscrowStatus(
      [
        { planId: "own", isOn: false, since: null },
        { planId: "mom", isOn: true, since: DEC_5 },
      ],
      DEC_1,
    );

    expect(status.configured).toBe(true);
    expect(status.createdAt).toBe(DEC_5);
    expect(status.removedAt).toBeNull();
  });

  it("reports when it was last turned off only while every plan is off", () => {
    const status = buildEscrowStatus(
      [{ planId: "own", isOn: false, since: null }],
      DEC_1,
    );

    expect(status).toEqual({
      configured: false,
      createdAt: null,
      removedAt: DEC_1,
      plans: [{ planId: "own", isOn: false, since: null }],
    });
  });
});

describe("applyEscrowChange", () => {
  const twoPlans: EscrowBackupStatus = buildEscrowStatus(
    [
      { planId: "own", isOn: true, since: DEC_1 },
      { planId: "mom", isOn: false, since: null },
    ],
    null,
  );

  it("turns one plan on and leaves the others as they were", () => {
    const next = applyEscrowChange(twoPlans, {
      planId: "mom",
      isOn: true,
      at: DEC_9,
    });

    expect(next.plans).toEqual([
      { planId: "own", isOn: true, since: DEC_1 },
      { planId: "mom", isOn: true, since: DEC_9 },
    ]);
    expect(next.configured).toBe(true);
  });

  it("stays configured when one of two plans is turned off", () => {
    const bothOn = applyEscrowChange(twoPlans, {
      planId: "mom",
      isOn: true,
      at: DEC_5,
    });
    const next = applyEscrowChange(bothOn, {
      planId: "own",
      isOn: false,
      at: DEC_9,
    });

    expect(next.configured).toBe(true);
    expect(next.createdAt).toBe(DEC_5);
    expect(next.removedAt).toBeNull();
    expect(next.plans[0]).toEqual({ planId: "own", isOn: false, since: null });
  });

  it("records the moment the last plan was turned off", () => {
    const next = applyEscrowChange(twoPlans, {
      planId: "own",
      isOn: false,
      at: DEC_9,
    });

    expect(next.configured).toBe(false);
    expect(next.createdAt).toBeNull();
    expect(next.removedAt).toBe(DEC_9);
  });

  it("keeps the original date of a plan that was already on", () => {
    const next = applyEscrowChange(twoPlans, {
      planId: "own",
      isOn: true,
      at: DEC_9,
    });

    expect(next.plans[0].since).toBe(DEC_1);
  });

  it("changes nothing for a plan the status doesn't list", () => {
    const next = applyEscrowChange(twoPlans, {
      planId: "unknown",
      isOn: false,
      at: DEC_9,
    });

    expect(next).toBe(twoPlans);
  });
});

describe("newPlanStartsWithEscrow", () => {
  const ownPlan = { id: "own", planType: "self" as const, createdAt: DEC_5 };
  const momPlan = {
    id: "mom",
    planType: "dependent" as const,
    createdAt: DEC_1,
  };
  const samPlan = {
    id: "sam",
    planType: "dependent" as const,
    createdAt: DEC_9,
  };

  it("copies the own plan's setting when the account has one", () => {
    expect(newPlanStartsWithEscrow([momPlan, ownPlan], ["own"])).toBe(true);
    expect(newPlanStartsWithEscrow([momPlan, ownPlan], ["mom"])).toBe(false);
  });

  it("copies the own plan even when an older plan is set differently", () => {
    // Mom's plan is older and has recovery on; the own plan has it off.
    expect(newPlanStartsWithEscrow([momPlan, samPlan, ownPlan], ["mom"])).toBe(
      false,
    );
  });

  it("copies the oldest owned plan when there is no own plan", () => {
    expect(newPlanStartsWithEscrow([samPlan, momPlan], ["mom"])).toBe(true);
    expect(newPlanStartsWithEscrow([samPlan, momPlan], ["sam"])).toBe(false);
  });

  it("starts an account's first plan with recovery off", () => {
    expect(newPlanStartsWithEscrow([], [])).toBe(false);
    expect(newPlanStartsWithEscrow([], ["left-over"])).toBe(false);
  });
});

describe("describeEscrowCoverage", () => {
  const on = (planId: string) => ({ planId, isOn: true, since: DEC_1 });
  const off = (planId: string) => ({ planId, isOn: false, since: null });

  it("says On when every plan has recovery on", () => {
    expect(describeEscrowCoverage([on("own"), on("mom")])).toBe("On");
  });

  it("says Off when no plan has", () => {
    expect(describeEscrowCoverage([off("own"), off("mom")])).toBe("Off");
  });

  it("counts the plans when only some have it on", () => {
    expect(describeEscrowCoverage([on("own"), off("mom"), on("sam")])).toBe(
      "On for 2 of 3 plans",
    );
    expect(describeEscrowCoverage([off("own"), on("mom")])).toBe(
      "On for 1 of 2 plans",
    );
  });
});

describe("cannotTurnOnHere", () => {
  it("holds the switch off when the plan's key isn't on this device", () => {
    expect(cannotTurnOnHere(false, false)).toBe(true);
  });

  it("lets a plan be turned off without its key", () => {
    expect(cannotTurnOnHere(true, false)).toBe(false);
  });

  it("leaves the switch usable while the key check is still running", () => {
    expect(cannotTurnOnHere(false, undefined)).toBe(false);
  });

  it("lets a plan with its key here be turned on", () => {
    expect(cannotTurnOnHere(false, true)).toBe(false);
  });
});
