import type { Plan } from "@/api/types";
import type {
  EscrowBackupStatus,
  KeyBackupStatus,
  RecoveryDocumentStatus,
} from "@/lib/crypto/types";

import {
  applyEscrowChange,
  buildEscrowStatus,
  describeEscrowCoverage,
  describeEscrowRestore,
  getEscrowPlanStatuses,
  getTurnOnAvailability,
  isEveryPlanBackedUp,
  newPlanStartsWithEscrow,
  type PlanEscrowChange,
  summarizePlanEscrowChanges,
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

describe("getTurnOnAvailability", () => {
  const check = (isKeyOnDevice: boolean | undefined, isChecking = false) => ({
    isKeyOnDevice,
    isChecking,
  });

  it("holds the switch off when the plan's key isn't on this device", () => {
    expect(getTurnOnAvailability(false, check(false))).toBe("needs_key");
  });

  it("lets a plan be turned off without its key", () => {
    expect(getTurnOnAvailability(true, check(false))).toBe("available");
    expect(getTurnOnAvailability(true, check(undefined, true))).toBe(
      "available",
    );
  });

  it("lets a plan with its key here be turned on", () => {
    expect(getTurnOnAvailability(false, check(true))).toBe("available");
  });

  it("waits while the first check is running", () => {
    expect(getTurnOnAvailability(false, check(undefined, true))).toBe(
      "checking",
    );
  });

  it("waits, instead of saying the key isn't here, while that answer is being checked again", () => {
    expect(getTurnOnAvailability(false, check(false, true))).toBe("checking");
  });

  it("doesn't wait on a second look for a key that was here", () => {
    expect(getTurnOnAvailability(false, check(true, true))).toBe("available");
  });

  it("leaves the switch usable when the check has no answer and isn't running", () => {
    // The check failed or the device is offline: a try that finds no key
    // says so.
    expect(getTurnOnAvailability(false, check(undefined))).toBe("available");
  });
});

describe("summarizePlanEscrowChanges", () => {
  /** A change as the mutation cache holds it. */
  const change = (
    status: PlanEscrowChange["status"],
    turnOn: boolean,
    submittedAt: number,
  ): PlanEscrowChange => ({ status, turnOn, submittedAt });

  it("shows nothing for a plan nobody has changed", () => {
    expect(summarizePlanEscrowChanges([], false)).toEqual({
      isPending: false,
      failedChange: null,
    });
  });

  it("waits while a change is on its way, whichever screen started it", () => {
    // The list is every change the cache holds for the plan, so a row
    // mounted after the tap (or on another screen) sees it too.
    expect(
      summarizePlanEscrowChanges([change("pending", true, 100)], false),
    ).toEqual({ isPending: true, failedChange: null });
  });

  it("keeps waiting for a turn-off that is paused while offline", () => {
    // A paused change is still "pending" in the cache.
    expect(
      summarizePlanEscrowChanges([change("pending", false, 100)], true),
    ).toEqual({ isPending: true, failedChange: null });
  });

  it("reports a turn-on that failed while the plan is still off", () => {
    expect(
      summarizePlanEscrowChanges([change("error", true, 100)], false),
    ).toEqual({ isPending: false, failedChange: "on" });
  });

  it("reports a turn-off that failed while the plan is still on", () => {
    expect(
      summarizePlanEscrowChanges([change("error", false, 100)], true),
    ).toEqual({ isPending: false, failedChange: "off" });
  });

  it("drops the failure once the plan is on after all", () => {
    // The failed request had reached the server, or the plan was turned on
    // from another device: the row must not read on and "couldn't be turned
    // on" at once.
    expect(
      summarizePlanEscrowChanges([change("error", true, 100)], true),
    ).toEqual({ isPending: false, failedChange: null });
  });

  it("drops a failure from one screen after the change worked from another", () => {
    const failedOnPlanPage = change("error", true, 100);
    const workedOnSettingsScreen = change("success", true, 200);

    expect(
      summarizePlanEscrowChanges(
        [failedOnPlanPage, workedOnSettingsScreen],
        true,
      ),
    ).toEqual({ isPending: false, failedChange: null });
    // Also before the refreshed status has arrived.
    expect(
      summarizePlanEscrowChanges(
        [failedOnPlanPage, workedOnSettingsScreen],
        false,
      ),
    ).toEqual({ isPending: false, failedChange: null });
  });

  it("hides an old failure while a new try is on its way", () => {
    expect(
      summarizePlanEscrowChanges(
        [change("error", true, 100), change("pending", true, 200)],
        false,
      ),
    ).toEqual({ isPending: true, failedChange: null });
  });

  it("reports the newest change, whatever order the list is in", () => {
    expect(
      summarizePlanEscrowChanges(
        [change("error", true, 200), change("success", false, 100)],
        false,
      ),
    ).toEqual({ isPending: false, failedChange: "on" });
  });

  it("ignores a change that hasn't started", () => {
    expect(
      summarizePlanEscrowChanges(
        [{ status: "idle", turnOn: undefined, submittedAt: 0 }],
        false,
      ),
    ).toEqual({ isPending: false, failedChange: null });
  });
});

describe("isEveryPlanBackedUp", () => {
  const NO_DOCUMENT: RecoveryDocumentStatus = {
    configured: false,
    createdAt: null,
    removedAt: null,
    uncoveredPlanIds: [],
  };
  /** A recovery document that opens every plan but the ones given. */
  const documentWithout = (
    uncoveredPlanIds: string[],
  ): RecoveryDocumentStatus => ({
    configured: true,
    createdAt: DEC_1,
    removedAt: null,
    uncoveredPlanIds,
  });
  /** Backup status for an own plan and Mom's plan. */
  const status = (
    escrowOn: { own: boolean; mom: boolean },
    recoveryPhrase: RecoveryDocumentStatus,
  ): KeyBackupStatus => ({
    escrow: buildEscrowStatus(
      [
        {
          planId: "own",
          isOn: escrowOn.own,
          since: escrowOn.own ? DEC_1 : null,
        },
        {
          planId: "mom",
          isOn: escrowOn.mom,
          since: escrowOn.mom ? DEC_5 : null,
        },
      ],
      null,
    ),
    recoveryPhrase,
  });

  it("is false when recovery is on for Mom's plan only and there is no document", () => {
    expect(
      isEveryPlanBackedUp(status({ own: false, mom: true }, NO_DOCUMENT)),
    ).toBe(false);
  });

  it("is false when nothing is set up", () => {
    expect(
      isEveryPlanBackedUp(status({ own: false, mom: false }, NO_DOCUMENT)),
    ).toBe(false);
  });

  it("is true when recovery is on for every plan", () => {
    expect(
      isEveryPlanBackedUp(status({ own: true, mom: true }, NO_DOCUMENT)),
    ).toBe(true);
  });

  it("is true when the document opens every plan", () => {
    expect(
      isEveryPlanBackedUp(
        status({ own: false, mom: false }, documentWithout([])),
      ),
    ).toBe(true);
  });

  it("is true when each plan is covered one way or the other", () => {
    expect(
      isEveryPlanBackedUp(
        status({ own: false, mom: true }, documentWithout(["mom"])),
      ),
    ).toBe(true);
  });

  it("is false when a plan is left out of both", () => {
    expect(
      isEveryPlanBackedUp(
        status({ own: true, mom: false }, documentWithout(["mom"])),
      ),
    ).toBe(false);
  });
});

describe("describeEscrowRestore", () => {
  const plan = (overrides: Partial<Plan>): Plan => ({
    id: "own",
    userId: "user-1",
    name: "My Legacy Plan",
    nickname: null,
    planType: "self",
    forName: null,
    forLastName: null,
    forCalledName: null,
    forRelationship: null,
    forEmail: null,
    e2eeEnabled: true,
    createdAt: DEC_1,
    updatedAt: DEC_1,
    ...overrides,
  });
  const own = plan({ id: "own" });
  const mom = plan({ id: "mom", planType: "dependent", forName: "Mom" });
  const pat = plan({ id: "pat", planType: "dependent", forName: "Pat" });

  it("reads as it always has for an account with one plan", () => {
    expect(describeEscrowRestore([own], ["own"])).toEqual({
      title: "You’re all set",
      restored:
        "Your key has been restored. All of your information is unlocked and ready on this device.",
      notRestored: null,
    });
  });

  it("names every plan when all of them came back", () => {
    expect(describeEscrowRestore([own, mom], ["mom", "own"])).toEqual({
      title: "You’re all set",
      restored:
        "Your plan and Mom’s plan have been restored. They’re unlocked and ready on this device.",
      notRestored: null,
    });
  });

  it("doesn't say all set when one plan came back and another didn't", () => {
    expect(describeEscrowRestore([own, mom], ["mom"])).toEqual({
      title: "Here’s what was restored",
      restored:
        "Mom’s plan has been restored. It’s unlocked and ready on this device.",
      notRestored:
        "Your plan wasn’t restored this time. If it’s locked when you open it, you can try again or restore it another way.",
    });
  });

  it("names several plans on each side", () => {
    const sam = plan({ id: "sam", planType: "dependent", forName: "Sam" });

    expect(describeEscrowRestore([own, mom, pat, sam], ["own", "pat"])).toEqual(
      {
        title: "Here’s what was restored",
        restored:
          "Your plan and Pat’s plan have been restored. They’re unlocked and ready on this device.",
        notRestored:
          "Mom’s plan and Sam’s plan weren’t restored this time. If one is locked when you open it, you can try again or restore it another way.",
      },
    );
  });

  it("uses a plan's nickname", () => {
    const named = plan({ id: "own", nickname: "Family binder" });

    expect(describeEscrowRestore([named, mom], ["own"]).restored).toBe(
      "Family binder has been restored. It’s unlocked and ready on this device.",
    );
  });
});
