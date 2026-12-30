import { askWords, TOPIC } from "./ask";
import { CATALOG } from "./catalog";
import {
  homeCard,
  nextDeck,
  nowHelps,
  rankSteps,
  type Answer,
  type PlanSnapshot,
} from "./engine";
import { planOverview } from "./overview";
import { guidePerson, NO_NAME, type PersonInput } from "./person";
import { homeWords, roomNote, stepLabel, stepWords, voice } from "./words";

const NOW = "2026-12-27T18:00:00.000Z";
const open = { left: Infinity };
const plan = (p: Partial<PlanSnapshot> = {}): PlanSnapshot => ({
  mode: "dependent",
  name: "Mom",
  progress: {},
  records: {},
  items: {},
  room: {
    entries: open,
    wishes: open,
    legacy_messages: open,
    trusted_contacts: { left: 1 },
  },
  loaded: true,
  now: NOW,
  ...p,
});
const helper = (p: Partial<PlanSnapshot> = {}) =>
  plan({ mode: "helper", name: "Linda", owner: "Linda", ...p });
const answered = (answer: Answer) =>
  Object.fromEntries(CATALOG.map((t) => [t.key, { answer, answeredAt: NOW }]));

describe("whose plan it is", () => {
  const today: PersonInput = {
    isViewingSharedPlan: false,
    isReadOnly: false,
    plan: { id: "p1" },
    sharedPlanInfo: null,
  };
  const shared = (over = {}, isReadOnly = false): PersonInput => ({
    ...today,
    isViewingSharedPlan: true,
    isReadOnly,
    sharedPlanInfo: { ownerFirstName: "Linda", planType: "self", ...over },
  });
  it("is your own plan today, and before anything has loaded", () => {
    const own = { mode: "self", name: "", owner: "" };
    expect(guidePerson(today)).toEqual(own);
    expect(guidePerson({ ...today, plan: null })).toEqual(own);
    expect(
      guidePerson({ ...today, plan: { id: "p1", planType: "self" } }),
    ).toEqual(own);
  });
  it("uses the name the owner uses, on a plan they manage", () => {
    const p = { id: "p1", planType: "dependent", forName: "Linda" };
    expect(guidePerson({ ...today, plan: p }).name).toBe("Linda");
    expect(
      guidePerson({ ...today, plan: { ...p, forCalledName: " Mom " } }),
    ).toEqual({ mode: "dependent", name: "Mom", owner: "" });
    expect(
      guidePerson({ ...today, plan: { ...p, forCalledName: "  " } }).name,
    ).toBe("Linda");
  });
  it("names the person, and who can make room, on a shared plan", () => {
    expect(guidePerson(shared())).toEqual({
      mode: "helper",
      name: "Linda",
      owner: "Linda",
    });
    // Dan manages Linda's plan and shared it with his sister
    expect(
      guidePerson(
        shared({
          ownerFirstName: "Dan",
          planType: "dependent",
          forName: "Linda",
        }),
      ),
    ).toEqual({ mode: "helper", name: "Linda", owner: "Dan" });
    expect(guidePerson(shared({}, true)).mode).toBe("viewer");
  });
  it("never leaves a name blank on someone else's plan", () => {
    for (const p of [
      shared({ ownerFirstName: "", forName: null }),
      { ...shared(), sharedPlanInfo: null },
      { ...today, plan: { id: "p1", planType: "dependent" } },
    ])
      expect(guidePerson(p).name).toBe(NO_NAME);
    expect(askWords("insurance", NO_NAME)).toMatch(/^I'd like/);
  });
});

describe("the words for someone helping", () => {
  const everyWord = (s: PlanSnapshot): string[] => [
    ...CATALOG.flatMap((t) => Object.values(voice(t.key, s))),
    ...rankSteps(s).flatMap((x) => Object.values(stepWords(x, s))),
    ...Object.values(homeWords(homeCard(s), s) ?? {}),
    ...nowHelps(s),
  ];
  const states: Partial<PlanSnapshot>[] = [
    {},
    { records: answered("in_place") },
    { records: answered("not_yet") },
    { records: answered("not_sure") },
    {
      progress: Object.fromEntries(
        CATALOG.map((t) => [t.key, { status: "complete" as const }]),
      ),
    },
  ];
  it("always has a name, never a blank or a placeholder", () => {
    for (const state of states)
      for (const s of [plan(state), helper(state)])
        for (const text of everyWord(s)) {
          expect(text).not.toMatch(/\{n\}|undefined|null/);
          expect(text).not.toMatch(/ 's| {2}/);
        }
  });
  it("doesn't change a word on your own plan", () => {
    const s = plan({ mode: "self", name: "", records: answered("not_yet") });
    for (const t of CATALOG) expect(voice(t.key, s)).toBe(t.self);
    expect(everyWord(s).join(" ")).not.toContain("Mom");
  });
  it("offers a conversation when a caregiver isn't sure, and for every wish", () => {
    const unsure = plan({ records: answered("not_sure") });
    for (const x of rankSteps(unsure))
      if (x.key !== "family.access") expect(x.action).toBe("ask");
    const wish = rankSteps(plan({ records: answered("not_yet") })).find((x) =>
      x.key.startsWith("wishes."),
    );
    expect(wish?.action).toBe("ask");
    // They said "not yet", so don't tell them they weren't sure
    if (wish)
      expect(
        stepWords(wish, plan({ records: answered("not_yet") })).why,
      ).not.toContain("weren't sure");
  });
  it("has something to say about every part", () => {
    const parts = CATALOG.filter((t) => t.key !== "family.access");
    expect(Object.keys(TOPIC).sort()).toEqual(parts.map((t) => t.key).sort());
    for (const t of parts) {
      const words = askWords(t.key, "Mom");
      expect(words).toMatch(/^Mom, I.+\?$/);
      expect(words).not.toMatch(/undefined|\{n\}/);
    }
  });
  it("doesn't credit the caregiver with what someone else saved", () => {
    const s = plan({
      items: {
        financial: [{ metadata: { institution: "Chase" } }],
        "digital.passwords": [{ metadata: {}, notes: "In the desk" }],
        insurance: [{ metadata: { provider: "X", policyNumber: "1" } }],
      },
    });
    const card = homeCard(s);
    expect(card.kind).toBe("review");
    expect(homeWords(card, s)?.title).not.toContain("You've");
    expect(homeWords(card, s)?.over).toContain("Mom's");
  });
  it("says asking, not looking", () => {
    expect(stepLabel("asking", plan())).toBe("Asking");
    expect(stepLabel("asking", plan({ mode: "self" }))).toBe("Looking");
  });
});

describe("what a helper is never offered", () => {
  it("can't invite people, so sharing isn't shown", () => {
    const s = helper({ records: answered("not_yet") });
    expect(rankSteps(s).map((x) => x.key)).not.toContain("family.access");
    expect(planOverview(s).total).toBe(27);
    expect(planOverview(s).groups.map((g) => g.title)).not.toContain("Family");
    expect(planOverview(plan()).total).toBe(28);
  });
  it("is told the plan is full, not to pay", () => {
    const full = { left: 0 };
    const room = {
      entries: full,
      wishes: full,
      legacy_messages: full,
      trusted_contacts: full,
    };
    expect(roomNote(helper())).toBe("This plan is full");
    const s = helper({ room, records: answered("not_yet") });
    for (const x of rankSteps(s))
      expect(stepWords(x, s).reason).not.toContain("paid");
    expect(roomNote(plan())).toContain("paid");
  });
  it("shows people who can only view nothing at all", () => {
    const s = helper({ mode: "viewer", records: answered("not_yet") });
    expect(nextDeck(s)).toBeNull();
    expect(rankSteps(s)).toEqual([]);
    expect(homeWords(homeCard(s), s)).toBeNull();
  });
});
