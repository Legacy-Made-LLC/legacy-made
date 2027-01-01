import { CATALOG, TASK } from "./catalog";
import { parseAnswer, sealedAnswer, taskOfRow } from "./answers";
import {
  homeCard,
  nextDeck,
  rankSteps,
  sortRowKey,
  type PlanSnapshot,
} from "./engine";
import { newPath, parsePath, pathWith, stepState, viewPath } from "./path";
import { formRoute, formTarget, itemToFinish, type GuideItem } from "./routes";
import { homeWords, stepWords } from "./words";

const NOW = "2026-12-27T18:00:00.000Z";
const room = { left: Infinity };
const plan = (p: Partial<PlanSnapshot> = {}): PlanSnapshot => ({
  mode: "self",
  progress: {},
  records: {},
  items: {},
  room: {
    entries: room,
    wishes: room,
    legacy_messages: room,
    trusted_contacts: { left: 1 },
  },
  loaded: true,
  now: NOW,
  ...p,
});
const item = (over: Partial<GuideItem>): GuideItem => ({
  id: "a",
  updatedAt: NOW,
  metadata: {},
  ...over,
});
const CHASE = { metadata: { institution: "Chase" } };

describe("answer rows", () => {
  const sealed = { ct: "abc", iv: "def", v: 1 };
  it("only reads rows that belong to a real task", () => {
    expect(taskOfRow(sortRowKey("financial"))).toBe("financial");
    expect(taskOfRow("financial")).toBeNull();
    expect(taskOfRow("lgps.sort.nope")).toBeNull();
    expect(taskOfRow("lgps.sort.toString")).toBeNull();
  });
  it("uses keys the server accepts", () => {
    for (const t of CATALOG)
      expect(sortRowKey(t.key)).toMatch(/^[a-zA-Z0-9._-]{1,255}$/);
  });
  it("never reads an ordinary progress row, or plain text, as an answer", () => {
    expect(sealedAnswer({ status: "complete" })).toBeNull();
    expect(sealedAnswer({ sort: { answer: "not_yet" } })).toBeNull();
    expect(sealedAnswer({ sort: { ...sealed, v: 2 } })).toBeNull();
    expect(sealedAnswer(null)).toBeNull();
    expect(sealedAnswer({ sort: sealed })).toEqual(sealed);
  });
  it("keeps what it knows and drops the rest", () => {
    expect(
      parseAnswer('{"answer":"not_yet","answeredBy":"u1","extra":true}'),
    ).toEqual(expect.objectContaining({ answer: "not_yet", answeredBy: "u1" }));
    expect(parseAnswer('{"answer":"maybe"}')).toBeNull();
    expect(parseAnswer("not json")).toBeNull();
    expect(parseAnswer("[]")).toBeNull();
  });
});

describe("the path", () => {
  const records = {
    "contacts.primary": { answer: "not_yet" as const },
    financial: { answer: "in_place" as const },
    insurance: { answer: "not_yet" as const },
  };
  it("is the best three steps, and walks through them one by one", () => {
    const s = plan({ records });
    const path = newPath(s);
    expect(path).toHaveLength(3);
    expect(viewPath(path, s).next?.key).toBe(path[0]);

    const some = plan({ records, items: { financial: [CHASE] } });
    const view = viewPath(path, some, "financial");
    expect(view.done).toBe(1);
    expect(view.rows.find((r) => r.key === "financial")?.state).toBe("done");
    expect(view.next?.key).not.toBe("financial");
    expect(view.rows.filter((r) => r.isNext)).toHaveLength(1);
  });
  it("doesn't offer the step they just came back from", () => {
    const s = plan({ records, items: { financial: [{ metadata: {} }] } });
    expect(stepState("financial", s)).toBe("started");
    expect(viewPath(["financial"], s, "financial").next).toBeNull();
    expect(viewPath(["financial"], s).next?.action).toBe("finish");
  });
  it("keeps a path the step is on, and starts a new one otherwise", () => {
    const s = plan({ records });
    expect(pathWith(["financial", "insurance"], "insurance", s)).toEqual([
      "financial",
      "insurance",
    ]);
    const fresh = pathWith([], "insurance", s);
    expect(fresh[0]).toBe("insurance");
    expect(new Set(fresh).size).toBe(fresh.length);
    expect(fresh.length).toBeLessThanOrEqual(3);
  });
  it("gives 'I'll look later' a week", () => {
    const at = (askingSince: string) =>
      stepState(
        "insurance",
        plan({ records: { insurance: { answer: "not_sure", askingSince } } }),
      );
    expect(at("2026-12-25T00:00:00Z")).toBe("asking");
    expect(at("2026-12-01T00:00:00Z")).toBe("open");
  });
  it("survives anything it finds in storage", () => {
    expect(parsePath(undefined)).toEqual([]);
    expect(parsePath("oops")).toEqual([]);
    expect(parsePath('{"a":1}')).toEqual([]);
    expect(parsePath('["financial","nope",3]')).toEqual(["financial"]);
  });
});

describe("keep going", () => {
  // Found by using it: two half-finished steps offered each other forever,
  // and the third was never reached.
  it("reaches every step once, instead of going back and forth", () => {
    const s = plan({
      items: {
        "contacts.primary": [{ metadata: {} }],
        financial: [{ metadata: {} }],
      },
      records: {
        "contacts.primary": { answer: "in_place" },
        financial: { answer: "in_place" },
        "digital.devices": { answer: "not_yet" },
      },
    });
    const path = ["contacts.primary", "financial", "digital.devices"];
    const opened = [path[0]];
    for (let i = 0; i < 6; i++) {
      const next = viewPath(path, s, opened[opened.length - 1], opened).next;
      if (!next) break;
      opened.push(next.key);
    }
    expect(opened).toEqual(path);
  });
});

describe("routes", () => {
  it("has a form for every task", () => {
    for (const t of CATALOG) {
      const route = formRoute(t.key, undefined, "new-id");
      expect(route).toMatch(
        t.pillar === "family_access" ? /^\/family/ : /^\/guide\//,
      );
      if (t.pillar !== "family_access")
        expect(route).toContain(`guideKey=${t.key}`);
    }
  });
  it("adds to lists, and opens single forms directly", () => {
    expect(formRoute("financial", undefined, "id1")).toBe(
      "/guide/vault/finances/accounts/id1?isNew=1&guideKey=financial",
    );
    expect(formRoute("financial", "old", "id1")).toBe(
      "/guide/vault/finances/accounts/old?guideKey=financial",
    );
    expect(formTarget("messages.story")).toMatchObject({ list: false });
    expect(formTarget("messages.people")).toMatchObject({ list: true });
  });
  it("goes back to the draft first", () => {
    const done = item({ id: "done", ...CHASE, completionStatus: "complete" });
    const draft = item({ id: "draft", completionStatus: "draft" });
    expect(itemToFinish("financial", [done, draft])?.id).toBe("draft");
    expect(itemToFinish("financial", [done])?.id).toBe("done");
    expect(itemToFinish("financial", [])).toBeUndefined();
  });
});

describe("words", () => {
  it("has something to say for every card, with no blanks", () => {
    const plans = [
      plan(),
      plan({ records: { "contacts.primary": { answer: "not_yet" } } }),
      plan({
        items: { financial: [CHASE], insurance: [{ metadata: {} }] },
        records: { financial: { answer: "in_place" } },
      }),
      plan({
        records: Object.fromEntries(
          CATALOG.map((t) => [t.key, { answer: "not_sure" as const }]),
        ),
      }),
      plan({
        progress: Object.fromEntries(
          CATALOG.map((t) => [t.key, { status: "not_applicable" as const }]),
        ),
      }),
    ];
    for (const s of plans) {
      const words = homeWords(homeCard(s), s);
      expect(words).not.toBeNull();
      expect(JSON.stringify(words)).not.toMatch(/undefined|\{n\}|null/);
      for (const step of rankSteps(s))
        expect(JSON.stringify(stepWords(step, s))).not.toMatch(
          /undefined|\{n\}/,
        );
    }
  });
  it("counts the cards correctly", () => {
    const s = plan();
    expect(nextDeck(s)?.keys).toHaveLength(3);
    expect(homeWords(homeCard(s), s)?.body).toMatch(/^Three quick questions/);
  });
  it("says what a half-finished step still needs", () => {
    const s = plan({ items: { financial: [{ metadata: {} }] } });
    const step = rankSteps(s).find((x) => x.key === "financial");
    expect(step && stepWords(step, s)).toMatchObject({
      title: `Finish ${TASK.financial.name}`,
      why: "It just needs the bank or institution.",
    });
  });
});
