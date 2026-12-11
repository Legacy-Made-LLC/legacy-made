import {
  environmentManager,
  MutationObserver,
  QueryClient,
} from "@tanstack/react-query";

import type { Plan } from "@/api/types";
import type {
  EscrowBackupStatus,
  KeyBackupStatus,
  RecoveryDocumentStatus,
} from "@/lib/crypto/types";

import { mutationKeys } from "@/lib/queryKeys";

import {
  applyEscrowChange,
  buildEscrowStatus,
  clearPlanEscrowFailures,
  describeBackupNudge,
  describeEscrowCoverage,
  describePlanRestore,
  getEscrowPlanStatuses,
  getTurnOnAvailability,
  isPlanBackedUp,
  newPlanStartsWithEscrow,
  type PlanEscrowChange,
  selectPlanEscrowChange,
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
      hasOutdatedFailure: false,
    });
  });

  it("waits while a change is on its way, whichever screen started it", () => {
    // The list is every change the cache holds for the plan, so a row
    // mounted after the tap (or on another screen) sees it too.
    expect(
      summarizePlanEscrowChanges([change("pending", true, 100)], false),
    ).toEqual({
      isPending: true,
      failedChange: null,
      hasOutdatedFailure: false,
    });
  });

  it("keeps waiting for a turn-off that is paused while offline", () => {
    // A paused change is still "pending" in the cache.
    expect(
      summarizePlanEscrowChanges([change("pending", false, 100)], true),
    ).toEqual({
      isPending: true,
      failedChange: null,
      hasOutdatedFailure: false,
    });
  });

  it("reports a turn-on that failed while the plan is still off", () => {
    expect(
      summarizePlanEscrowChanges([change("error", true, 100)], false),
    ).toEqual({
      isPending: false,
      failedChange: "on",
      hasOutdatedFailure: false,
    });
  });

  it("reports a turn-off that failed while the plan is still on", () => {
    expect(
      summarizePlanEscrowChanges([change("error", false, 100)], true),
    ).toEqual({
      isPending: false,
      failedChange: "off",
      hasOutdatedFailure: false,
    });
  });

  it("drops the failure once the plan is on after all, and flags it to be cleared", () => {
    // The failed request had reached the server, or the plan was turned on
    // from another device: the row must not read on and "couldn't be turned
    // on" at once.
    expect(
      summarizePlanEscrowChanges([change("error", true, 100)], true),
    ).toEqual({
      isPending: false,
      failedChange: null,
      hasOutdatedFailure: true,
    });
  });

  it("drops a failure from one screen after the change worked from another", () => {
    const failedOnPlanPage = change("error", true, 100);
    const workedOnSettingsScreen = change("success", true, 200);

    expect(
      summarizePlanEscrowChanges(
        [failedOnPlanPage, workedOnSettingsScreen],
        true,
      ),
    ).toEqual({
      isPending: false,
      failedChange: null,
      hasOutdatedFailure: false,
    });
    // Also before the refreshed status has arrived.
    expect(
      summarizePlanEscrowChanges(
        [failedOnPlanPage, workedOnSettingsScreen],
        false,
      ),
    ).toEqual({
      isPending: false,
      failedChange: null,
      hasOutdatedFailure: false,
    });
  });

  it("hides an old failure while a new try is on its way", () => {
    expect(
      summarizePlanEscrowChanges(
        [change("error", true, 100), change("pending", true, 200)],
        false,
      ),
    ).toEqual({
      isPending: true,
      failedChange: null,
      hasOutdatedFailure: false,
    });
  });

  it("reports the newest change, whatever order the list is in", () => {
    expect(
      summarizePlanEscrowChanges(
        [change("error", true, 200), change("success", false, 100)],
        false,
      ),
    ).toEqual({
      isPending: false,
      failedChange: "on",
      hasOutdatedFailure: false,
    });
  });

  it("ignores a change that hasn't started", () => {
    expect(
      summarizePlanEscrowChanges(
        [{ status: "idle", turnOn: undefined, submittedAt: 0 }],
        false,
      ),
    ).toEqual({
      isPending: false,
      failedChange: null,
      hasOutdatedFailure: false,
    });
  });
});

describe("isPlanBackedUp", () => {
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

  it("asks about the open plan alone when recovery is on for one plan only", () => {
    const momOnly = status({ own: false, mom: true }, NO_DOCUMENT);

    expect(isPlanBackedUp(momOnly, "mom")).toBe(true);
    expect(isPlanBackedUp(momOnly, "own")).toBe(false);
  });

  it("is false for each plan when nothing is set up", () => {
    const nothing = status({ own: false, mom: false }, NO_DOCUMENT);

    expect(isPlanBackedUp(nothing, "own")).toBe(false);
    expect(isPlanBackedUp(nothing, "mom")).toBe(false);
  });

  it("is true for a plan the recovery document opens", () => {
    const documentOnly = status(
      { own: false, mom: false },
      documentWithout([]),
    );

    expect(isPlanBackedUp(documentOnly, "own")).toBe(true);
    expect(isPlanBackedUp(documentOnly, "mom")).toBe(true);
  });

  it("is false for a plan the document was made before", () => {
    const beforeMom = status(
      { own: false, mom: false },
      documentWithout(["mom"]),
    );

    expect(isPlanBackedUp(beforeMom, "own")).toBe(true);
    expect(isPlanBackedUp(beforeMom, "mom")).toBe(false);
  });

  it("is true when the plan is covered one way or the other", () => {
    const either = status({ own: false, mom: true }, documentWithout(["mom"]));

    expect(isPlanBackedUp(either, "own")).toBe(true);
    expect(isPlanBackedUp(either, "mom")).toBe(true);
  });

  it("doesn't know about a plan the status doesn't list yet", () => {
    // The status was read before the plan existed: nothing is suggested
    // until the next one arrives.
    expect(
      isPlanBackedUp(status({ own: true, mom: true }, NO_DOCUMENT), "sam"),
    ).toBeUndefined();
  });
});

/** An owned plan; the user's own unless told otherwise. */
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

describe("describeBackupNudge", () => {
  it("names the open plan in the backup suggestion when there are several", () => {
    expect(describeBackupNudge(own, 2)).toBe(
      "Set up a recovery method for your plan so you can restore access to it if you lose your phone or switch devices.",
    );
    expect(describeBackupNudge(mom, 2)).toBe(
      "Set up a recovery method for Mom’s plan so you can restore access to it if you lose your phone or switch devices.",
    );
  });

  it("keeps the usual backup suggestion for an account with one plan", () => {
    expect(describeBackupNudge(own, 1)).toBeNull();
    expect(describeBackupNudge(mom, 1)).toBeNull();
  });
});

describe("describePlanRestore", () => {
  it("reads as it always has for an account with one plan", () => {
    expect(describePlanRestore([own], ["own"])).toEqual({
      title: "You’re all set",
      restored:
        "Your key has been restored. All of your information is unlocked and ready on this device.",
      notRestored: null,
      backupMismatch: null,
    });
  });

  it("names every plan when all of them came back", () => {
    expect(describePlanRestore([own, mom], ["mom", "own"])).toEqual({
      title: "You’re all set",
      restored:
        "Your plan and Mom’s plan have been restored. They’re unlocked and ready on this device.",
      notRestored: null,
      backupMismatch: null,
    });
  });

  it("doesn't say all set when one plan came back and another didn't", () => {
    expect(describePlanRestore([own, mom], ["mom"])).toEqual({
      title: "Here’s what was restored",
      restored:
        "Mom’s plan has been restored. It’s unlocked and ready on this device.",
      notRestored:
        "Your plan wasn’t restored this time. If it’s locked when you open it, you’ll be shown the ways to restore it.",
      backupMismatch: null,
    });
  });

  it("names several plans on each side", () => {
    const sam = plan({ id: "sam", planType: "dependent", forName: "Sam" });

    expect(describePlanRestore([own, mom, pat, sam], ["own", "pat"])).toEqual({
      title: "Here’s what was restored",
      restored:
        "Your plan and Pat’s plan have been restored. They’re unlocked and ready on this device.",
      notRestored:
        "Mom’s plan and Sam’s plan weren’t restored this time. If one is locked when you open it, you’ll be shown the ways to restore it.",
      backupMismatch: null,
    });
  });

  it("uses a plan's nickname", () => {
    const named = plan({ id: "own", nickname: "Family binder" });

    expect(describePlanRestore([named, mom], ["own"])?.restored).toBe(
      "Family binder has been restored. It’s unlocked and ready on this device.",
    );
  });

  it("doesn't say all set when the one plan isn't among the restored", () => {
    expect(describePlanRestore([own], ["someone-else"])).toBeNull();
    expect(describePlanRestore([own], [])).toBeNull();
  });

  describe("when the device kept its own key over the backup's", () => {
    it("says the one plan is ready and how to replace the backup", () => {
      expect(describePlanRestore([own], [], ["own"])).toEqual({
        title: "Here’s what we found",
        restored: "Your information is unlocked and ready on this device.",
        notRestored: null,
        backupMismatch:
          "The backup Legacy Made keeps didn’t match the key already on this device, so this device kept its own key. If everything in the plan shows on this device, you can replace the backup: turn Legacy Made recovery off and back on.",
      });
    });

    it("names the plan beside one that was restored and one that wasn't", () => {
      expect(describePlanRestore([own, mom, pat], ["mom"], ["own"])).toEqual({
        title: "Here’s what was restored",
        restored:
          "Mom’s plan has been restored. It’s unlocked and ready on this device.",
        notRestored:
          "Pat’s plan wasn’t restored this time. If it’s locked when you open it, you’ll be shown the ways to restore it.",
        backupMismatch:
          "The backup Legacy Made keeps for your plan didn’t match the key already on this device, so this device kept its own key. If everything in that plan shows on this device, you can replace the backup: turn Legacy Made recovery off and back on for that plan.",
      });
    });

    it("doesn't say plans were restored when the device kept its own key for each", () => {
      expect(describePlanRestore([own, mom], [], ["own", "mom"])).toEqual({
        title: "Here’s what we found",
        restored:
          "Your plan and Mom’s plan are unlocked and ready on this device.",
        notRestored: null,
        backupMismatch:
          "The backups Legacy Made keeps for your plan and Mom’s plan didn’t match the keys already on this device, so this device kept its own keys. If everything in those plans shows on this device, you can replace the backups: turn Legacy Made recovery off and back on for each of them.",
      });
      expect(describePlanRestore([own, mom], [], ["mom"])?.restored).toBe(
        "Mom’s plan is unlocked and ready on this device.",
      );
    });

    it("points to a new recovery document when that was the method", () => {
      expect(
        describePlanRestore([own], [], ["own"], "document")?.backupMismatch,
      ).toBe(
        "Your recovery document didn’t match the key already on this device, so this device kept its own key. If everything in the plan shows on this device, you can replace the document by creating a new one.",
      );
      expect(
        describePlanRestore([own, mom], ["own"], ["mom"], "document")
          ?.backupMismatch,
      ).toBe(
        "Your recovery document didn’t match the key already on this device for Mom’s plan, so this device kept its own key. If everything in that plan shows on this device, you can replace the document by creating a new one.",
      );
      expect(
        describePlanRestore(
          [own, mom, pat],
          ["pat"],
          ["own", "mom"],
          "document",
        )?.backupMismatch,
      ).toBe(
        "Your recovery document didn’t match the keys already on this device for your plan and Mom’s plan, so this device kept its own keys. If everything in those plans shows on this device, you can replace the document by creating a new one.",
      );
    });

    it("counts a plan in both lists as restored", () => {
      expect(describePlanRestore([own], ["own"], ["own"])).toMatchObject({
        title: "You’re all set",
        backupMismatch: null,
      });
    });
  });

  it("doesn't say plans were restored when none of the owned ones were", () => {
    expect(describePlanRestore([own, mom], ["someone-else"])).toBeNull();
    expect(describePlanRestore([own, mom], [])).toBeNull();
    expect(describePlanRestore([], ["own"])).toBeNull();
  });
});

/**
 * The switch's reading of the real mutation cache, without React:
 * - a row is a MutationObserver (what useMutation creates) that stays
 *   subscribed while the row is mounted, with the success step of
 *   useSetPlanEscrowMutation
 * - `read` is what usePlanEscrowSwitch does on each render: sum up the
 *   plan's cached changes, then clear a failure the setting has caught up
 *   with
 */
describe("a failed change is cleared from the cache, not hidden", () => {
  const PLAN_ID = "mom";
  const OTHER_PLAN_ID = "sam";
  /** How long the cache keeps an ended change nobody holds (the default). */
  const CACHE_TIME_MS = 5 * 60 * 1000;

  // React Native runs query-core as a client; so must this test, or ended
  // changes would never be dropped from the cache.
  beforeAll(() => environmentManager.setIsServer(() => false));
  beforeEach(() => jest.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => jest.useRealTimers());

  /** Mount a row for a plan. `server.fails` decides how its changes end. */
  function mountRow(
    client: QueryClient,
    server: { fails: boolean },
    planId = PLAN_ID,
  ) {
    const observer = new MutationObserver<string, Error, { turnOn: boolean }>(
      client,
      {
        mutationKey: mutationKeys.crypto.planEscrow(planId),
        mutationFn: async () => {
          if (server.fails) throw new Error("network");
          return "changed";
        },
        onSuccess: () =>
          clearPlanEscrowFailures(client.getMutationCache(), planId),
        retry: false,
      },
    );
    const unmount = observer.subscribe(() => {});
    return {
      /** Flip the switch and wait for the change to end. */
      flip: (turnOn: boolean) => observer.mutate({ turnOn }).catch(() => {}),
      unmount,
    };
  }

  /** What a mounted row for the plan shows, given the server's setting. */
  function read(client: QueryClient, isOn: boolean, planId = PLAN_ID) {
    const cache = client.getMutationCache();
    const summary = summarizePlanEscrowChanges(
      cache
        .findAll({
          mutationKey: mutationKeys.crypto.planEscrow(planId),
          exact: true,
        })
        .map(selectPlanEscrowChange),
      isOn,
    );
    if (summary.hasOutdatedFailure) clearPlanEscrowFailures(cache, planId);
    return summary.failedChange;
  }

  it("doesn't bring a failure back after the change later worked from another row", async () => {
    const client = new QueryClient();
    const server = { fails: true };
    // The recovery screen stays mounted under the plan's page.
    const rowUnderneath = mountRow(client, server);
    const rowOnTop = mountRow(client, server);

    // 1. Turning on from the screen underneath fails.
    await rowUnderneath.flip(true);
    expect(read(client, false)).toBe("on");

    // 2. Trying again from the plan's page works, and so does turning it
    //    off again there.
    jest.advanceTimersByTime(10_000);
    server.fails = false;
    await rowOnTop.flip(true);
    expect(read(client, true)).toBeNull();
    jest.advanceTimersByTime(10_000);
    await rowOnTop.flip(false);
    expect(read(client, false)).toBeNull();

    // 3. The plan's page closes and the cache drops its two changes. The
    //    old failure is gone too, so nothing comes back.
    rowOnTop.unmount();
    jest.advanceTimersByTime(CACHE_TIME_MS + 1000);
    expect(read(client, false)).toBeNull();

    rowUnderneath.unmount();
  });

  it("doesn't bring a failure back after the setting was changed somewhere else", async () => {
    const client = new QueryClient();
    const row = mountRow(client, { fails: true });

    // 1. Turning on fails here.
    await row.flip(true);
    expect(read(client, false)).toBe("on");

    // 2. Another device turns it on: the failure no longer applies.
    expect(read(client, true)).toBeNull();

    // 3. That device turns it off again: the old note stays away.
    expect(read(client, false)).toBeNull();

    row.unmount();
  });

  it("keeps a failure that still applies, on every row for the plan", async () => {
    const client = new QueryClient();
    const server = { fails: true };
    const row = mountRow(client, server);

    await row.flip(true);

    // Read twice: reading clears nothing while the plan is still off.
    expect(read(client, false)).toBe("on");
    expect(read(client, false)).toBe("on");

    row.unmount();
  });

  it("lets the row that held a cleared failure make its next change", async () => {
    const client = new QueryClient();
    const server = { fails: true };
    const row = mountRow(client, server);

    // 1. A failure is cleared while its row still holds it.
    await row.flip(true);
    expect(read(client, true)).toBeNull();
    expect(client.getMutationCache().getAll()).toHaveLength(0);

    // 2. The row's next change fails and is reported as usual.
    jest.advanceTimersByTime(10_000);
    await row.flip(false);
    expect(read(client, true)).toBe("off");

    // 3. Unmounting and waiting leaves nothing behind.
    row.unmount();
    jest.advanceTimersByTime(CACHE_TIME_MS + 1000);
    expect(client.getMutationCache().getAll()).toHaveLength(0);
  });

  it("leaves another plan's failure, and changes that didn't fail, alone", async () => {
    const client = new QueryClient();
    const failing = { fails: true };
    const working = { fails: false };
    const momRow = mountRow(client, failing);
    const samRow = mountRow(client, failing, OTHER_PLAN_ID);
    const momRowThatWorks = mountRow(client, working);

    await momRow.flip(true);
    await samRow.flip(true);
    await momRowThatWorks.flip(true);

    // Mom's failure went when her change worked; the change that worked
    // and Sam's failure are still there.
    const cache = client.getMutationCache();
    expect(
      cache
        .findAll({ mutationKey: mutationKeys.crypto.planEscrow(PLAN_ID) })
        .map((mutation) => mutation.state.status),
    ).toEqual(["success"]);
    expect(read(client, false, OTHER_PLAN_ID)).toBe("on");

    momRow.unmount();
    samRow.unmount();
    momRowThatWorks.unmount();
  });
});
