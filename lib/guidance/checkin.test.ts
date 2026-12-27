import { parseAnswer } from "./answers";
import { CATALOG } from "./catalog";
import { monthAndYear, savedNames } from "./checkin";
import {
  dueForReview,
  homeCard,
  lastChecked,
  whoseWords,
  type GuideRecord,
  type PlanSnapshot,
  type SavedItem,
} from "./engine";
import { planOverview } from "./overview";
import { homeWords } from "./words";

const NOW = "2026-12-27T18:00:00.000Z";
const open = { left: Infinity };
const DAY = 24 * 60 * 60 * 1000;
const ago = (days: number) =>
  new Date(Date.parse(NOW) - days * DAY).toISOString();
const done = (days: number) => ({
  status: "complete" as const,
  completedAt: ago(days),
});
const plan = (p: Partial<PlanSnapshot> = {}): PlanSnapshot => ({
  mode: "self",
  progress: {},
  records: {},
  items: {},
  room: {
    entries: open,
    wishes: open,
    legacy_messages: open,
    trusted_contacts: open,
  },
  loaded: true,
  now: NOW,
  ...p,
});

const BANK: SavedItem = { metadata: { institution: "Chase" } };
const POLICY: SavedItem = {
  metadata: { provider: "State Farm", policyNumber: "1" },
};
const HOUSE: SavedItem = { metadata: { addressDescription: "Home" } };
const PERSON: SavedItem = { metadata: { firstName: "Al", phone: "1" } };
const CARE = "wishes.carePrefs.whatMatters";
const VALUES: SavedItem = { metadata: { values: ["x"] }, updatedAt: ago(1) };

describe("check-in", () => {
  const bank = (days: number, record?: GuideRecord, item = BANK) =>
    plan({
      progress: { financial: done(days) },
      items: { financial: [item] },
      records: record ? { financial: record } : {},
    });
  /** The first cards are answered, so nothing comes before a check-in. */
  const settled = (): PlanSnapshot => {
    const s = bank(400);
    s.progress["contacts.primary"] = { status: "not_applicable" };
    s.progress.insurance = { status: "not_applicable" };
    return s;
  };

  it("waits six months for things that change often, a year for the rest", () => {
    expect(dueForReview(bank(179))).toEqual([]);
    expect(dueForReview(bank(180))).toEqual(["financial"]);
    const house = (days: number) =>
      plan({
        progress: { property: done(days) },
        items: { property: [HOUSE] },
      });
    expect(dueForReview(house(364))).toEqual([]);
    expect(dueForReview(house(365))).toEqual(["property"]);
  });
  it("starts over after Still right, and after an edit", () => {
    expect(dueForReview(bank(400, { checkedAt: ago(10) }))).toEqual([]);
    expect(dueForReview(bank(400, { checkedAt: ago(200) }))).toHaveLength(1);
    expect(
      dueForReview(bank(400, undefined, { ...BANK, updatedAt: ago(3) })),
    ).toEqual([]);
  });
  it("stays quiet for two weeks after Not now", () => {
    expect(dueForReview(bank(400, { skippedAt: ago(13) }))).toEqual([]);
    expect(dueForReview(bank(400, { skippedAt: ago(14) }))).toHaveLength(1);
  });
  it("ignores dates it can't read", () => {
    const odd = bank(400, { checkedAt: "soon", skippedAt: "never" });
    expect(lastChecked("financial", odd)).toBe(ago(400));
    odd.progress.financial = { status: "complete", completedAt: "?" };
    expect(dueForReview(odd)).toEqual([]);
    odd.progress.financial = { status: "complete" };
    expect(dueForReview(odd)).toEqual([]);
  });
  it("shows three at most, longest ago first", () => {
    const s = plan({
      progress: {
        financial: done(200),
        insurance: done(500),
        property: done(400),
        "contacts.primary": done(300),
      },
      items: {
        financial: [BANK],
        insurance: [POLICY],
        property: [HOUSE],
        "contacts.primary": [PERSON],
      },
    });
    expect(dueForReview(s)).toEqual([
      "insurance",
      "property",
      "contacts.primary",
    ]);
  });
  it("never asks about messages or people invited", () => {
    const keys = CATALOG.filter(
      (t) => t.pillar === "messages" || t.pillar === "family_access",
    ).map((t) => t.key);
    expect(keys.length).toBeGreaterThan(0);
    const s = plan({
      progress: Object.fromEntries(keys.map((k) => [k, done(2000)])),
      items: Object.fromEntries(
        keys.map((k) => [k, [{ title: "Hi", metadata: {} }]]),
      ),
    });
    expect(dueForReview(s)).toEqual([]);
  });
  it("never asks someone who can only look, or before the plan has loaded", () => {
    expect(dueForReview({ ...bank(400), mode: "viewer" })).toEqual([]);
    expect(dueForReview({ ...bank(400), loaded: false })).toEqual([]);
  });
  it("comes after a step that's waiting, and before a new set of cards", () => {
    expect(homeCard(bank(400)).kind).toBe("begin");
    expect(homeCard(settled()).kind).toBe("check_in");
    const withStep = settled();
    withStep.records[CARE] = { answer: "not_yet", answeredAt: NOW };
    expect(homeCard(withStep).kind).not.toBe("check_in");
  });
  it("says whose plan it is", () => {
    const own = settled();
    const mom: PlanSnapshot = { ...own, mode: "dependent", name: "Mom" };
    expect(homeWords(homeCard(own), own)?.title).toBe("Is this still right?");
    expect(homeWords(homeCard(mom), mom)?.title).toBe(
      "Is this still right for Mom?",
    );
  });
});

describe("what a check-in shows", () => {
  it("names what's saved", () => {
    const bankNamed = (institution: string) => ({ metadata: { institution } });
    expect(savedNames([])).toBe("");
    expect(savedNames([{ title: "Draft", metadata: {} }])).toBe("");
    expect(savedNames([PERSON])).toBe("Al");
    expect(savedNames([BANK, BANK])).toBe("Chase");
    expect(savedNames(["A", "B", "C"].map(bankNamed))).toBe("A, B and C");
    expect(savedNames(["A", "B", "C", "D"].map(bankNamed))).toBe(
      "A, B and 2 more",
    );
  });
  it("shows the month, or nothing", () => {
    expect(monthAndYear("2026-06-15T12:00:00.000Z")).toBe("June 2026");
    expect(monthAndYear("?")).toBe("");
    expect(monthAndYear(null)).toBe("");
  });
});

describe("whose words", () => {
  const wish = (record: GuideRecord, item = VALUES): PlanSnapshot =>
    plan({
      mode: "dependent",
      name: "Mom",
      items: { [CARE]: [item] },
      records: { [CARE]: record },
    });
  const theirs: GuideRecord = { words: "theirs", wordsFor: ago(1) };
  const note = (s: PlanSnapshot) =>
    planOverview(s)
      .groups.flatMap((g) => g.rows)
      .map((r) => r.note)
      .filter(Boolean);

  it("is never assumed", () => {
    expect(whoseWords(CARE, wish({}))).toBeNull();
    expect(whoseWords(CARE, wish({ words: "theirs" }))).toBeNull();
    expect(note(wish({}))).toEqual([]);
  });
  it("stops counting once the wish is edited or removed", () => {
    expect(whoseWords(CARE, wish(theirs))).toBe("theirs");
    expect(
      whoseWords(CARE, wish(theirs, { ...VALUES, updatedAt: NOW })),
    ).toBeNull();
    expect(whoseWords(CARE, { ...wish(theirs), items: {} })).toBeNull();
  });
  it("shows on the plan page, to each person in their own terms", () => {
    expect(note(wish(theirs))).toEqual(["In Mom's own words"]);
    expect(note({ ...wish(theirs), mode: "self", name: "" })).toEqual([
      "In your own words",
    ]);
    expect(note(wish({ ...theirs, words: "understood" }))).toEqual([
      "A best understanding",
    ]);
  });
  it("is only for wishes", () => {
    const s = plan({
      items: { financial: [{ ...BANK, updatedAt: NOW }] },
      records: { financial: { words: "theirs", wordsFor: NOW } },
    });
    expect(whoseWords("financial", s)).toBeNull();
  });
  it("survives saving, and drops anything it doesn't know", () => {
    const saved = { ...theirs, checkedAt: NOW };
    expect(parseAnswer(JSON.stringify(saved))).toMatchObject(saved);
    expect(parseAnswer('{"words":"hers"}')).toBeNull();
  });
});
