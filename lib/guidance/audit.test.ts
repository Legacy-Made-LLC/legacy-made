import { existsSync, readdirSync } from "fs";
import { join } from "path";

import { parseAnswer } from "./answers";
import { CATALOG } from "./catalog";
import {
  canMarkWords,
  dueForReview,
  homeCard,
  isWaitingToAsk,
  lastChecked,
  nowHelps,
  type PlanSnapshot,
  type SavedItem,
} from "./engine";
import { planOverview } from "./overview";
import { stepState } from "./path";
import { NO_NAME } from "./person";
import { formRoute, sectionRoute, sharingTab } from "./routes";
import { homeWords } from "./words";

const NOW = "2026-12-27T18:00:00.000Z";
const ago = (days: number) =>
  new Date(Date.parse(NOW) - days * 86_400_000).toISOString();
const open = { left: Infinity };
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
const forMom = (p: Partial<PlanSnapshot> = {}) =>
  plan({ mode: "dependent", name: "Mom", ...p });
const APP = join(__dirname, "../../app");

/** Follows a link through the app folder the way the router does. */
function screenExists(link: string): boolean {
  const parts = link.split("?")[0].split("/").filter(Boolean);
  const walk = (dir: string, rest: string[]): boolean => {
    if (!existsSync(dir)) return false;
    const names = readdirSync(dir);
    const groups = names.filter((n) => /^\(.+\)$/.test(n));
    if (rest.length === 0)
      return (
        names.includes("index.tsx") ||
        groups.some((g) => walk(join(dir, g), []))
      );
    const [next, ...later] = rest;
    if (later.length === 0) {
      if (names.includes(`${next}.tsx`)) return true;
      if (names.some((n) => /^\[.+\]\.tsx$/.test(n))) return true;
    }
    return names
      .filter((n) => n === next || /^\[[^\]]+\]$/.test(n) || groups.includes(n))
      .some((n) =>
        walk(join(dir, n), groups.includes(n) && n !== next ? rest : later),
      );
  };
  return walk(APP, parts);
}

describe("every link leads to a screen that exists", () => {
  it("can tell a missing screen", () => {
    expect(screenExists("/(app)/(tabs)/home")).toBe(true);
    expect(screenExists("/(app)/(tabs)/nowhere")).toBe(false);
    expect(screenExists("/family/nowhere/at/all")).toBe(false);
  });
  it.each(CATALOG.map((t) => t.key))("%s", (key) => {
    expect(screenExists(sectionRoute(key))).toBe(true);
    expect(screenExists(formRoute(key, undefined, "new-id"))).toBe(true);
    expect(screenExists(formRoute(key, "saved-id", "new-id"))).toBe(true);
  });
  it("finds the tab for sharing in this version of the app", () => {
    const names = readdirSync(join(APP, "(app)/(tabs)")).map((n) =>
      n.replace(".tsx", ""),
    );
    const tab = sharingTab({
      routes: [{ state: { routes: [{ state: { routeNames: names } }] } }],
    });
    expect(tab).not.toBeNull();
    expect(screenExists(tab ?? "")).toBe(true);
  });
  it("works before and after 1.5.0, and with no tabs open", () => {
    const tabs = (...routeNames: string[]) => ({ routeNames });
    expect(sharingTab(tabs("information", "family"))).toMatch(/family$/);
    expect(sharingTab(tabs("information", "plans"))).toMatch(/plans$/);
    // The invite form's own folder isn't the tab
    expect(sharingTab(tabs("family", "guide"))).toBeNull();
    for (const odd of [undefined, null, 1, {}, { routes: [null, {}] }])
      expect(sharingTab(odd)).toBeNull();
  });
});

describe("a backup saved at sign-up", () => {
  const contact = (isPrimary: boolean): SavedItem => ({
    metadata: { firstName: "Al", phone: "1", isPrimary },
  });
  const helps = (s: PlanSnapshot, ...c: SavedItem[]) =>
    nowHelps({ ...s, items: { "contacts.primary": c } });
  it("isn't called the first person to call", () => {
    expect(helps(forMom(), contact(false))).toEqual(["who can step in"]);
    expect(helps(forMom(), contact(false), contact(true))).toEqual([
      "who to call first",
    ]);
  });
  it("changes nothing on your own plan", () => {
    expect(helps(plan(), contact(false))).toEqual(["who to call first"]);
  });
});

describe("check-in without a finish date", () => {
  const bank = (updatedAt?: string): SavedItem => ({
    metadata: { institution: "Chase" },
    updatedAt,
  });
  const s = (item: SavedItem, p: Partial<PlanSnapshot> = {}) =>
    plan({ items: { financial: [item] }, ...p });
  it("counts what's saved and usable but never marked complete", () => {
    expect(dueForReview(s(bank(ago(200))))).toEqual(["financial"]);
    expect(dueForReview(s(bank(ago(20))))).toEqual([]);
    expect(
      dueForReview(
        s(bank(ago(200)), { records: { financial: { checkedAt: ago(1) } } }),
      ),
    ).toEqual([]);
  });
  it("leaves out drafts, and anything with no date", () => {
    const draft: SavedItem = { ...bank(ago(400)), completionStatus: "draft" };
    expect(dueForReview(s(draft))).toEqual([]);
    expect(lastChecked("financial", s(bank()))).toBeNull();
    expect(dueForReview(s(bank()))).toEqual([]);
  });
});

describe("asking someone, then writing part of it down", () => {
  const half: SavedItem = { metadata: { provider: "Co" } };
  const s = (items: SavedItem[]) =>
    forMom({
      items: { insurance: items },
      records: { insurance: { answer: "not_sure", askingSince: ago(1) } },
    });
  it("waits a week while nothing is written", () => {
    expect(isWaitingToAsk("insurance", s([]))).toBe(true);
    expect(stepState("insurance", s([]))).toBe("asking");
  });
  it("offers to finish it as soon as something is", () => {
    expect(isWaitingToAsk("insurance", s([half]))).toBe(false);
    expect(stepState("insurance", s([half]))).toBe("started");
    const contacts: SavedItem = { metadata: { firstName: "A", phone: "1" } };
    const settled = s([half]);
    settled.items["contacts.primary"] = [contacts];
    settled.items.financial = [{ metadata: { institution: "x" } }];
    settled.items["digital.email"] = [{ title: "x", notes: "y", metadata: {} }];
    expect(homeCard(settled).kind).toBe("finish");
  });
});

describe("marking whose words, later on", () => {
  const CARE = "wishes.carePrefs.whatMatters";
  const wish: SavedItem = { metadata: { values: ["x"] }, updatedAt: NOW };
  const row = (s: PlanSnapshot) =>
    planOverview(s)
      .groups.flatMap((g) => g.rows)
      .filter((r) => r.asksWords)
      .map((r) => r.key);
  it("is offered on the plan page for every wish written for someone else", () => {
    expect(row(forMom({ items: { [CARE]: [wish] } }))).toEqual([CARE]);
    // Still there after an edit cleared the mark
    const edited = forMom({
      items: { [CARE]: [wish] },
      records: { [CARE]: { words: "theirs", wordsFor: ago(9) } },
    });
    expect(row(edited)).toEqual([CARE]);
  });
  it("is never offered for nothing, for what's locked, or on your own plan", () => {
    const locked: SavedItem = { metadata: { isEncrypted: true } };
    expect(canMarkWords(CARE, forMom())).toBe(false);
    expect(canMarkWords(CARE, forMom({ items: { [CARE]: [locked] } }))).toBe(
      false,
    );
    expect(row(plan({ items: { [CARE]: [wish] } }))).toEqual([]);
    expect(row(forMom({ mode: "viewer", items: { [CARE]: [wish] } }))).toEqual(
      [],
    );
  });
});

it("drops a saved date it can't read", () => {
  expect(parseAnswer('{"answer":"not_yet","skippedAt":"soon"}')).toEqual({
    answer: "not_yet",
  });
  expect(parseAnswer('{"skippedAt":"soon"}')).toBeNull();
});

it("starts a line with a capital when there's no name", () => {
  const s = forMom({ name: NO_NAME });
  expect(homeWords({ kind: "review", ready: 2 }, s)?.over).toBe(
    "This person's plan so far",
  );
});

/** From every start, whatever people answer, Home always has a way forward. */
it("never leaves someone stuck", () => {
  const stuck: string[] = [];
  const answers = ["in_place", "not_yet", "not_sure"] as const;
  for (const mode of ["self", "dependent", "helper"] as const)
    for (const answer of answers)
      for (let n = 0; n <= CATALOG.length; n++) {
        const s = plan({
          mode,
          name: "Mom",
          records: Object.fromEntries(
            CATALOG.slice(0, n).map((t) => [t.key, { answer }]),
          ),
        });
        const card = homeCard(s);
        const words = homeWords(card, s);
        const isRest = card.kind === "waiting" || card.kind === "done";
        if (!words || (words.cta === "" && !isRest) || isRest)
          stuck.push(`${mode} ${answer} ${n} ${card.kind}`);
      }
  expect(stuck).toEqual([]);
});
