import type { Plan, SharedPlan } from "@/api/types";

import {
  describeSharedPlanOwner,
  formatNameList,
  getInitial,
  getOwnedPlanAccent,
  getOwnedPlanNameInSentence,
  getOwnedPlanNames,
  getPlanAccent,
  getSharedPlanAccent,
  OWN_PLAN_ACCENT,
  PLAN_ACCENT_PALETTE,
} from "./planDisplay";

const plan = (overrides: Partial<Plan>): Plan => ({
  id: "plan-1",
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
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

describe("getPlanAccent", () => {
  it("gives the user's own plan the sage accent", () => {
    expect(getPlanAccent("any-id", true)).toBe(OWN_PLAN_ACCENT);
    expect(getOwnedPlanAccent(plan({ planType: "self" }))).toBe(
      OWN_PLAN_ACCENT,
    );
  });

  it("picks another plan's accent from the palette, never sage", () => {
    const ids = Array.from({ length: 50 }, (_, index) => `plan-${index}`);
    for (const id of ids) {
      const accent = getPlanAccent(id, false);
      expect(PLAN_ACCENT_PALETTE).toContain(accent);
      expect(accent).not.toEqual(OWN_PLAN_ACCENT);
    }
  });

  it("keeps the same accent for the same plan id", () => {
    const id = "0b9f6c1e-2f6a-4a51-9a39-0d4f6c1b7e11";
    expect(getPlanAccent(id, false)).toBe(getPlanAccent(id, false));
  });

  it("spreads different plans across the palette", () => {
    const ids = Array.from({ length: 200 }, (_, index) => `plan-${index}`);
    const used = new Set(ids.map((id) => getPlanAccent(id, false)));
    expect(used.size).toBe(PLAN_ACCENT_PALETTE.length);
  });

  it("uses the palette for a plan the user manages and for a shared plan", () => {
    const managed = plan({ id: "managed", planType: "dependent" });
    expect(PLAN_ACCENT_PALETTE).toContain(getOwnedPlanAccent(managed));

    const shared = { planId: "shared", planType: "self" } as SharedPlan;
    expect(PLAN_ACCENT_PALETTE).toContain(getSharedPlanAccent(shared));
  });
});

describe("getInitial", () => {
  it("returns the first letter, uppercased", () => {
    expect(getInitial("linda")).toBe("L");
    expect(getInitial("  mom ")).toBe("M");
  });

  it("keeps a first letter outside the basic plane whole", () => {
    expect(getInitial("𝒜da")).toBe("𝒜");
  });

  it("returns an empty string without a name", () => {
    expect(getInitial(null)).toBe("");
    expect(getInitial(undefined)).toBe("");
    expect(getInitial("   ")).toBe("");
  });
});

describe("formatNameList", () => {
  it("joins names for running text", () => {
    expect(formatNameList([])).toBe("");
    expect(formatNameList(["My plan"])).toBe("My plan");
    expect(formatNameList(["My plan", "Linda’s plan"])).toBe(
      "My plan and Linda’s plan",
    );
    expect(formatNameList(["A", "B", "C"])).toBe("A, B, and C");
  });
});

describe("getOwnedPlanNames", () => {
  const ownedPlans = [
    plan({ id: "own" }),
    plan({ id: "linda", planType: "dependent", forName: "Linda" }),
    plan({ id: "dad", planType: "dependent", forName: "Bob", nickname: "Dad" }),
  ];

  it("names the given plans in the order the user's plans are listed", () => {
    expect(getOwnedPlanNames(ownedPlans, ["dad", "own"])).toEqual([
      "My plan",
      "Dad",
    ]);
    expect(getOwnedPlanNames(ownedPlans, ["linda"])).toEqual(["Linda’s plan"]);
  });

  it("leaves out ids that aren't the user's plans", () => {
    expect(getOwnedPlanNames(ownedPlans, ["gone"])).toEqual([]);
  });
});

describe("getOwnedPlanNameInSentence", () => {
  it('calls the user\'s own plan "your plan" inside a sentence', () => {
    expect(getOwnedPlanNameInSentence(plan({ planType: "self" }))).toBe(
      "your plan",
    );
    expect(
      getOwnedPlanNameInSentence(plan({ planType: "self" }), "start"),
    ).toBe("Your plan");
  });

  it("keeps a nickname and another person's plan name as they are", () => {
    const linda = plan({ planType: "dependent", forName: "Linda" });
    const named = plan({ planType: "self", nickname: "Family binder" });

    expect(getOwnedPlanNameInSentence(linda)).toBe("Linda’s plan");
    expect(getOwnedPlanNameInSentence(linda, "start")).toBe("Linda’s plan");
    expect(getOwnedPlanNameInSentence(named)).toBe("Family binder");
  });
});

describe("describeSharedPlanOwner", () => {
  const shared = (overrides: Partial<SharedPlan>): SharedPlan =>
    ({
      planType: "self",
      forName: null,
      ownerFirstName: "Sarah",
      ownerLastName: "Ray",
      ...overrides,
    }) as SharedPlan;

  it("says who shared their own plan", () => {
    expect(describeSharedPlanOwner(shared({}))).toBe("Shared by Sarah Ray");
  });

  it("says who manages a plan about someone else", () => {
    expect(
      describeSharedPlanOwner(
        shared({ planType: "dependent", forName: "Linda" }),
      ),
    ).toBe("Managed by Sarah Ray");
  });
});
