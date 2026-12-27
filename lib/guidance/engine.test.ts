import { CATALOG, DECKS, DECK_ORDER, TASK } from "./catalog";
import {
  buildDeck,
  canInviteSubject,
  conflicts,
  contactsCounted,
  decideNudge,
  dueForReview,
  enoughForNow,
  guideStatus,
  homeCard,
  nextDeck,
  nowHelps,
  rankSteps,
  readEvidence,
  readyToComplete,
  swipe,
  viewPlan,
  viewTask,
  type GuideRecord,
  type Mode,
  type PlanSnapshot,
  type SavedItem,
} from "./engine";

const NOW = "2026-12-27T04:00:00.000Z";
const FREE = {
  entries: { left: 5 },
  wishes: { left: 3 },
  legacy_messages: { left: 2 },
  trusted_contacts: { left: 1 },
};
const FULL = {
  entries: { left: 0 },
  wishes: { left: 0 },
  legacy_messages: { left: 0 },
  trusted_contacts: { left: 0 },
};
const plan = (o: Partial<PlanSnapshot> = {}): PlanSnapshot => ({
  mode: "self",
  progress: {},
  records: {},
  items: {},
  room: FREE,
  now: NOW,
  loaded: true,
  ...o,
});
const MODES: Mode[] = ["self", "dependent", "subject", "helper", "viewer"];

/** A saved item that passes its check, for every task. */
const GOOD: Record<string, SavedItem> = Object.fromEntries(
  CATALOG.map((t) => [
    t.key,
    {
      title: "Rex",
      notes: "Notebook in the desk",
      metadata: {
        firstName: "A",
        phone: "8015550100",
        institution: "Bank",
        provider: "Co",
        policyNumber: "1",
        location: "Safe",
        addressDescription: "Home",
        designatedCaretaker: "Alex",
        username: "a@b.c",
        service: "iPhone",
        values: ["x"],
        conditions: ["x"],
        preference: "balanced",
        proxyName: "Alex",
        preferredSetting: "home",
        disposition: "burial",
        serviceType: "private",
        decision: "yes-all",
        gratitude: "Thanks",
        tradition: "other",
        decisionMaker: "Alex",
        recipientName: "Sam",
        writtenMessage: "Hi",
        writtenStory: "Once",
        occasion: "Wedding",
        accessStatus: "accepted",
      },
    },
  ]),
);
const PART: SavedItem = { metadata: {} };
const LOCKED: SavedItem = {
  metadata: { isEncrypted: true, encrypted: { ct: "x", iv: "y", v: 1 } },
};

describe("catalog covers the app", () => {
  it("has all 27 app tasks plus shared access, once each", () => {
    expect(CATALOG).toHaveLength(28);
    expect(new Set(CATALOG.map((t) => t.key)).size).toBe(28);
  });
  it("puts every task in a set of three cards or fewer", () => {
    for (const d of DECK_ORDER)
      expect(CATALOG.filter((t) => t.deck === d).length).toBeLessThanOrEqual(3);
  });
  it("names the person in every caregiver question and never says 'your'", () => {
    for (const t of CATALOG) {
      expect(t.care.step.includes("{n}") || t.care.q.includes("{n}")).toBe(
        true,
      );
      expect(/\byour\b/i.test(t.care.q + t.care.step)).toBe(false);
    }
  });
});

describe("reads what the app's forms really save", () => {
  it("finds a pet's name in the title, and never counts the word Draft as a name", () => {
    const metadata = {
      species: "Dog",
      breed: null,
      designatedCaretaker: "Alex",
    };
    expect(readEvidence("pets", [{ title: "Rex", metadata }]).level).toBe(
      "usable",
    );
    expect(readEvidence("pets", [{ title: "Draft", metadata }]).level).toBe(
      "started",
    );
  });
  it("finds How to Access in notes for email, passwords and devices", () => {
    for (const key of [
      "digital.email",
      "digital.passwords",
      "digital.devices",
    ]) {
      const metadata = {
        service: "Gmail",
        username: null,
        importance: "Medium",
        notes: "Notebook in the desk",
      };
      expect(readEvidence(key, [{ title: "Main", metadata }]).level).toBe(
        "usable",
      );
      expect(
        readEvidence(key, [
          { title: "Main", metadata: { ...metadata, notes: null } },
        ]).level,
      ).toBe("started");
    }
  });
});

describe("every combination of status, answer, saved info and role", () => {
  const statuses = [
    undefined,
    "in_progress",
    "complete",
    "not_applicable",
  ] as const;
  const records: (GuideRecord | undefined)[] = [
    undefined,
    { answer: "in_place" },
    { answer: "not_yet" },
    { answer: "not_sure" },
  ];
  let n = 0;
  it("always lands somewhere sensible", () => {
    for (const mode of MODES)
      for (const t of CATALOG)
        for (const status of statuses)
          for (const record of records)
            for (const items of [
              [],
              [PART],
              [GOOD[t.key]],
              [{ ...GOOD[t.key], completionStatus: "draft" as const }],
              [LOCKED],
            ])
              for (const room of [FREE, FULL]) {
                n++;
                const s = plan({
                  mode,
                  room,
                  progress: { [t.key]: status && { status } },
                  records: { [t.key]: record },
                  items: { [t.key]: items },
                });
                const v = viewTask(t.key, s);
                const step = rankSteps(s).find((x) => x.key === t.key);
                if (status === "complete") expect(v.standing).toBe("complete");
                if (status === "not_applicable")
                  expect(v.standing).toBe("set_aside");
                if (
                  v.standing === "complete" ||
                  v.standing === "set_aside" ||
                  v.standing === "ready"
                )
                  expect(step).toBeUndefined();
                // Saved info outranks the swipe
                if (
                  !status &&
                  items.length &&
                  items[0] === GOOD[t.key] &&
                  t.key !== "family.access"
                )
                  expect(v.standing).toBe("ready");
                // A form the free plan would refuse is always flagged, so it leads to the paywall and not a failed save
                expect(!!step?.needsRoom).toBe(
                  step?.action === "add" && room === FULL,
                );
                // A caregiver writes wishes only after saying they've talked about them
                if (
                  (mode === "dependent" || mode === "helper") &&
                  t.pillar === "wishes" &&
                  record?.answer !== "in_place"
                )
                  expect(step?.action).not.toBe("add");
                // Saved but locked on this device is never treated as missing
                if (items[0] === LOCKED) {
                  expect(step).toBeUndefined();
                  expect(
                    DECK_ORDER.some((d) =>
                      buildDeck(d, s).keys.includes(t.key),
                    ),
                  ).toBe(false);
                }
                if (mode === "viewer") {
                  expect(step).toBeUndefined();
                  expect(readyToComplete(s)).toEqual([]);
                }
                const inDeck = DECK_ORDER.some((d) =>
                  buildDeck(d, s).keys.includes(t.key),
                );
                if (inDeck) expect(v.standing).toBe("unsorted");
              }
    expect(n).toBe(22400);
  });
});

describe("a swipe is a claim, not a completion", () => {
  it("never writes a complete status, in any role or direction", () => {
    for (const mode of MODES)
      for (const t of CATALOG)
        for (const dir of ["right", "left", "unsure", "aside"] as const)
          expect(
            swipe(t.key, dir, plan({ mode }), "u").progress?.status,
          ).not.toBe("complete");
  });
  it("asks before setting aside something already saved, and refuses for contacts", () => {
    expect(
      swipe("pets", "aside", plan({ items: { pets: [PART] } }), "u").confirm,
    ).toBe("has_saved_items");
    expect(swipe("contacts.primary", "aside", plan(), "u").confirm).toBe(
      "cannot_set_aside",
    );
  });
  it("means the same four things in every role", () => {
    for (const mode of ["self", "dependent", "helper"] as const) {
      expect(swipe("pets", "left", plan({ mode }), "u").record?.answer).toBe(
        "not_yet",
      );
      expect(swipe("pets", "unsure", plan({ mode }), "u").record?.answer).toBe(
        "not_sure",
      );
    }
  });
  it("undo restores what was there, including an earlier status", () => {
    const s = plan({
      progress: { pets: { status: "in_progress" } },
      records: { pets: { answer: "not_yet" } },
    });
    expect(swipe("pets", "aside", s, "u").undo).toEqual({
      progress: { status: "in_progress" },
      record: { answer: "not_yet" },
    });
  });
});

describe("couldn't load is never the same as nothing saved", () => {
  it("shows no cards, steps, prompts or conflicts until loaded", () => {
    const s = plan({
      loaded: false,
      records: { pets: { answer: "not_yet" } },
      items: { financial: [GOOD.financial] },
    });
    expect(guideStatus(s)).toBe("loading");
    expect([
      nextDeck(s),
      rankSteps(s),
      readyToComplete(s),
      conflicts(s),
    ]).toEqual([null, [], [], []]);
  });
});

describe("evidence", () => {
  it("treats the onboarding contact, a draft with no phone, as started", () => {
    const e = readEvidence("contacts.primary", [
      { metadata: { firstName: "Alex", phone: "" }, completionStatus: "draft" },
    ]);
    expect(e).toMatchObject({
      level: "started",
      missing: "a phone number or email",
    });
  });
  it("wants a policy number, agent or file for insurance", () => {
    expect(
      readEvidence("insurance", [
        { metadata: { provider: "Co", policyType: "Life" } },
      ]).level,
    ).toBe("started");
    expect(
      readEvidence("insurance", [{ metadata: { provider: "Co" }, files: 1 }])
        .level,
    ).toBe("usable");
  });
  it("counts an undecided donation choice as not decided", () => {
    expect(
      readEvidence("wishes.endOfLife.organDonation", [
        { metadata: { decision: "undecided" } },
      ]).level,
    ).toBe("started");
  });
  it("flags contradictions", () => {
    const s = plan({
      progress: {
        pets: { status: "not_applicable" },
        insurance: { status: "complete" },
      },
      items: { pets: [PART] },
    });
    expect(
      conflicts(s)
        .map((v) => v.flag)
        .sort(),
    ).toEqual(["complete_but_empty", "set_aside_but_saved"]);
    expect(nowHelps(s)).toEqual([]);
  });
});

describe("order", () => {
  const all = (answer: GuideRecord["answer"]) =>
    Object.fromEntries(CATALOG.map((t) => [t.key, { answer }]));
  it("starts a new person with who to call, then essentials, not sensitive topics", () => {
    const top = rankSteps(plan({ records: all("not_yet") }));
    expect(top[0].key).toBe("contacts.primary");
    expect(
      top.slice(0, 7).every((x) => !DECKS[TASK[x.key].deck].sensitive),
    ).toBe(true);
  });
  it("brings care wishes forward once trust is built", () => {
    const items = {
      "contacts.primary": [GOOD["contacts.primary"]],
      pets: [GOOD.pets],
      "digital.email": [GOOD["digital.email"]],
      financial: [GOOD.financial],
      property: [GOOD.property],
    };
    const top = rankSteps(plan({ records: all("not_yet"), items }))
      .slice(0, 3)
      .map((x) => x.key);
    expect(top).toContain("wishes.endOfLife.organDonation");
    expect(top).toContain("family.access");
  });
  it("starts with what they already have over something new of equal need", () => {
    const top = rankSteps(
      plan({
        records: {
          financial: { answer: "in_place" },
          insurance: { answer: "not_yet" },
        },
      }),
    );
    expect(top[0]).toMatchObject({ key: "financial", action: "add" });
  });
  it("never puts two heavy topics back to back when anything lighter is left", () => {
    const items = {
      "contacts.primary": [GOOD["contacts.primary"]],
      pets: [GOOD.pets],
      financial: [GOOD.financial],
      insurance: [GOOD.insurance],
      property: [GOOD.property],
      "wishes.endOfLife.organDonation": [
        GOOD["wishes.endOfLife.organDonation"],
      ],
    };
    const top = rankSteps(
      plan({
        records: all("not_yet"),
        items,
        lastKey: "wishes.endOfLife.organDonation",
      }),
    )[0];
    expect(DECKS[TASK[top.key].deck].sensitive).toBe(false);
  });
  it("does not push documents at someone who said they have none", () => {
    const top = rankSteps(plan({ records: all("not_yet") })).map((x) => x.key);
    expect(top.indexOf("documents.legal")).toBeGreaterThan(
      top.indexOf("financial"),
    );
    expect(top.indexOf("documents.legal")).toBeGreaterThan(
      top.indexOf("insurance"),
    );
  });
  it("backs off after a skip, then returns", () => {
    const base = { answer: "not_yet" as const };
    const recs = (skippedAt: string) => ({
      "contacts.primary": { ...base, skips: 1, skippedAt },
      "digital.email": base,
    });
    expect(rankSteps(plan({ records: recs(NOW) }))[0].key).toBe(
      "digital.email",
    );
    expect(
      rankSteps(plan({ records: recs("2026-12-01T00:00:00Z") }))[0].key,
    ).toBe("contacts.primary");
  });
  it("holds sensitive decks until five things are in place", () => {
    const records = Object.fromEntries(
      CATALOG.filter((t) => !DECKS[t.deck].sensitive).map((t) => [
        t.key,
        { answer: "not_yet" as const },
      ]),
    );
    expect(nextDeck(plan({ records }))).toBeNull();
    expect(
      nextDeck(
        plan({
          records,
          items: {
            pets: [GOOD.pets],
            financial: [GOOD.financial],
            insurance: [GOOD.insurance],
            property: [GOOD.property],
            "digital.email": [GOOD["digital.email"]],
          },
        }),
      )?.id,
    ).toBe("care");
  });
});

describe("roles and hard moments", () => {
  it("stops everything when the person has died", () => {
    const s = plan({ passed: true, records: { pets: { answer: "not_yet" } } });
    expect(nextDeck(s)).toBeNull();
    expect(rankSteps(s)).toEqual([]);
    expect(conflicts(s)).toEqual([]);
  });
  it("does not offer helpers an invite the API would refuse", () => {
    expect(buildDeck("access", plan({ mode: "helper" })).keys).not.toContain(
      "family.access",
    );
  });
  it("talks to the person a plan is about as themselves, but leaves inviting to the owner", () => {
    const s = plan({
      mode: "subject",
      records: {
        insurance: { answer: "not_sure" },
        "wishes.carePrefs.whatMatters": { answer: "not_yet" },
      },
    });
    expect(
      rankSteps(s)
        .map((x) => x.action)
        .sort(),
    ).toEqual(["add", "check"]);
    expect(buildDeck("access", s).keys).not.toContain("family.access");
  });
  it("never counts the person the plan is about toward the contact limit", () => {
    const mom = { accessStatus: "accepted", isPlanSubject: true },
      sister = { accessStatus: "pending" };
    expect(contactsCounted([mom])).toBe(0);
    expect(
      contactsCounted([mom, sister, { accessStatus: "revoked_by_owner" }]),
    ).toBe(1);
    expect(canInviteSubject("dependent", [sister])).toBe(true);
    expect(canInviteSubject("dependent", [mom])).toBe(false); // one at a time
    expect(
      canInviteSubject("dependent", [{ ...mom, accessStatus: "declined" }]),
    ).toBe(true);
    expect(canInviteSubject("self", [])).toBe(false);
  });
  it("offers what still fits before what needs a paid plan, and hides neither", () => {
    const top = rankSteps(
      plan({
        room: { ...FREE, entries: { left: 0 } },
        records: {
          insurance: { answer: "not_yet" },
          "digital.email": { answer: "not_yet" },
          "wishes.endOfLife.organDonation": { answer: "not_yet" },
        },
        items: {
          pets: [GOOD.pets],
          financial: [GOOD.financial],
          property: [GOOD.property],
          people: [GOOD.people],
          "contacts.primary": [GOOD["contacts.primary"]],
        },
      }),
    );
    expect(top.map((x) => !!x.needsRoom)).toEqual([false, true, true]);
  });
  it("reviews finished work after about six months", () => {
    const s = plan({
      progress: {
        insurance: { status: "complete", completedAt: "2026-05-01" },
        financial: { status: "complete", completedAt: "2026-12-01" },
      },
      items: { insurance: [GOOD.insurance], financial: [GOOD.financial] },
    });
    expect(dueForReview(s)).toEqual(["insurance"]);
  });
});

describe("reminders", () => {
  const n = {
    enabled: true,
    hasDevice: true,
    everyDays: 7,
    daysSinceSent: 7,
    daysSinceActive: 5,
    unopened: 0,
    paused: false,
  };
  it("follows the person's schedule and stays quiet otherwise", () => {
    expect(decideNudge(n)).toEqual({ send: true, everyDays: 7 });
    expect(decideNudge({ ...n, enabled: false })).toMatchObject({ why: "off" });
    expect(decideNudge({ ...n, paused: true })).toMatchObject({
      why: "paused",
    });
    expect(decideNudge({ ...n, daysSinceActive: 1 })).toMatchObject({
      why: "active",
    });
    expect(decideNudge({ ...n, unopened: 2 })).toMatchObject({
      why: "too_soon",
    });
    expect(decideNudge({ ...n, unopened: 2, daysSinceSent: 14 })).toEqual({
      send: true,
      everyDays: 14,
    });
    expect(decideNudge({ ...n, unopened: 6, daysSinceSent: 90 })).toMatchObject(
      { why: "resting" },
    );
  });
});

describe("the one card on Home", () => {
  const first = CATALOG.filter((t) => t.deck === "first").map((t) => t.key);
  const answers = (
    keys: string[],
    answer: GuideRecord["answer"] = "not_yet",
    answeredBy = "dan",
  ) =>
    Object.fromEntries(
      keys.map((k) => [k, { answer, answeredAt: NOW, answeredBy }]),
    );
  const DRAFT = {
    ...GOOD["contacts.primary"],
    completionStatus: "draft" as const,
  };
  it("starts a new person with the first deck, even when onboarding left a half-filled contact", () => {
    expect(
      homeCard(plan({ items: { "contacts.primary": [DRAFT] } })),
    ).toMatchObject({ kind: "begin", deck: { id: "first" } });
  });
  it("shows a longtime user what they've done before asking anything", () => {
    const s = plan({
      items: { pets: [GOOD.pets], financial: [GOOD.financial] },
    });
    expect(homeCard(s)).toEqual({ kind: "review", ready: 2 });
    expect(homeCard(s, { reviewed: true }).kind).toBe("begin");
  });
  it("picks up where they left off, before anything else they could do", () => {
    const s = plan({ records: answers(first.slice(0, 1)) });
    expect(homeCard(s, { viewer: "dan" })).toMatchObject({
      kind: "resume",
      left: 2,
      mine: true,
    });
    expect(homeCard(s, { viewer: "linda" })).toMatchObject({
      kind: "resume",
      mine: false,
    });
  });
  it("then finishes what's half done, then gives one step, then the next chunk", () => {
    const s = plan({
      records: answers(first),
      items: { insurance: [{ metadata: { provider: "Co" } }] },
    });
    expect(homeCard(s)).toMatchObject({
      kind: "finish",
      step: { key: "insurance" },
    });
    s.items.insurance = [GOOD.insurance];
    expect(homeCard(s)).toMatchObject({
      kind: "step",
      step: { key: "contacts.primary" },
    });
    for (const k of first) s.items[k] = [GOOD[k]];
    expect(homeCard(s)).toMatchObject({
      kind: "next_deck",
      deck: { id: "access" },
    });
  });
  it("moves on from things they put off, and is honest when that's all that's left", () => {
    const later = { answer: "not_yet" as const, skips: 1, skippedAt: NOW };
    const s = plan({
      records: { ...answers(first), "contacts.primary": later },
    });
    expect(homeCard(s)).toMatchObject({ kind: "step" });
    expect((homeCard(s) as { step: { key: string } }).step.key).not.toBe(
      "contacts.primary",
    );
    const all = plan({
      records: Object.fromEntries(CATALOG.map((t) => [t.key, later])),
    });
    expect(homeCard(all)).toMatchObject({ kind: "waiting" });
    expect(homeCard({ ...all, now: "2027-01-20T00:00:00Z" }).kind).toBe("step"); // comes back
  });
  it("keeps the backup prompt first, but never in front of a loss, a viewer or a loading plan", () => {
    const o = { backupDue: true };
    expect(
      homeCard(plan({ records: answers(first.slice(0, 2)) }), o).kind,
    ).toBe("backup");
    expect(homeCard(plan({ passed: true }), o).kind).toBe("resting");
    expect(homeCard(plan({ mode: "viewer" }), o).kind).toBe("view_only");
    expect(homeCard(plan({ loaded: false }), o).kind).toBe("loading");
  });
  it("never says done while a card is still unseen", () => {
    // Someone who set aside everything they could still gets offered the heavier decks
    const s = plan({
      progress: Object.fromEntries(
        CATALOG.filter((t) => t.skippable && !DECKS[t.deck].sensitive).map(
          (t) => [t.key, { status: "not_applicable" as const }],
        ),
      ),
      items: {
        "contacts.primary": [GOOD["contacts.primary"]],
        "contacts.backup": [GOOD["contacts.backup"]],
        "family.access": [GOOD["family.access"]],
      },
    });
    expect(homeCard(s)).toMatchObject({
      kind: "next_deck",
      deck: { id: "care" },
    });
  });
});

describe("small sets that stop early", () => {
  const no = { answer: "not_yet" as const },
    yes = { answer: "in_place" as const };
  it("asks everyone three cards first, with or without a contact from sign-up", () => {
    expect(nextDeck(plan())?.keys).toEqual([
      "contacts.primary",
      "financial",
      "insurance",
    ]);
    expect(
      nextDeck(
        plan({
          items: {
            "contacts.primary": [
              {
                title: "Alex",
                metadata: { firstName: "Alex" },
                completionStatus: "draft",
              },
            ],
          },
        }),
      )?.keys.sort(),
    ).toEqual(["digital.email", "financial", "insurance"]);
  });
  it("two Not yet answers end the set, and Home offers a step, not the leftover card", () => {
    const s = plan({ records: { "contacts.primary": no, financial: no } });
    expect(enoughForNow("first", s)).toBe(true);
    expect(homeCard(s)).toMatchObject({
      kind: "step",
      step: { key: "contacts.primary" },
    });
    expect(nextDeck(s)?.id).toBe("access");
  });
  it("keeps going when anything is in place or unsure", () => {
    expect(
      enoughForNow(
        "first",
        plan({ records: { "contacts.primary": yes, financial: no } }),
      ),
    ).toBe(false);
    expect(
      enoughForNow("first", plan({ records: { "contacts.primary": no } })),
    ).toBe(false);
  });
  it("never asks about a will before something is saved, and always comes back for skipped cards", () => {
    const light = CATALOG.filter(
      (t) => !DECKS[t.deck].sensitive && t.deck !== "papers",
    );
    const records = Object.fromEntries(
      light
        .filter((t) => !["insurance", "digital.devices"].includes(t.key))
        .map((t) => [t.key, no]),
    );
    expect(nextDeck(plan({ records }))).toMatchObject({
      title: "A few we skipped",
      keys: ["insurance", "digital.devices"].sort(
        (a, b) =>
          CATALOG.findIndex((t) => t.key === a) -
          CATALOG.findIndex((t) => t.key === b),
      ),
    });
    expect(nextDeck(plan({ records, items: { pets: [GOOD.pets] } }))?.id).toBe(
      "papers",
    );
  });
});

describe("5,000 simulated people", () => {
  it("everyone can finish, nobody gets stuck, nothing completes by itself", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let longest = 0,
      paywalled = 0;
    for (let p = 0; p < 5000; p++) {
      const mode = (["self", "dependent", "helper", "subject"] as const)[p % 4];
      const left = (p >> 2) % 2 ? Infinity : 5;
      const s = plan({
        mode,
        room: {
          entries: { left },
          wishes: { left: (p >> 2) % 2 ? Infinity : 3 },
          legacy_messages: { left: (p >> 2) % 2 ? Infinity : 2 },
          trusted_contacts: { left: 1 },
        },
      });
      let turns = 0,
        hitLimit = false;
      for (;;) {
        if (++turns > 400) throw new Error("stuck");
        const card = p % 25 < 8 ? homeCard(s, { reviewed: true }) : null;
        if (card?.kind === "done") {
          expect(nextDeck(s)).toBeNull();
          expect(rankSteps(s)).toEqual([]);
        }
        const deck = nextDeck(s);
        if (deck) expect(deck.keys.length).toBeLessThanOrEqual(3);
        if (deck) {
          for (const key of deck.keys) {
            if (enoughForNow(deck.id, s)) {
              if (deck.title !== "A few we skipped") break;
            }
            const x = rnd();
            const r = swipe(
              key,
              x < 0.4
                ? "right"
                : x < 0.7
                  ? "left"
                  : x < 0.9
                    ? "unsure"
                    : "aside",
              s,
              "u",
            );
            if (r.progress) s.progress[key] = r.progress;
            else s.records[key] = r.record ?? swipe(key, "left", s, "u").record;
          }
        }
        const step = rankSteps(s)[0];
        if (!step) {
          if (!nextDeck(s)) break;
          continue;
        }
        const { key, action } = step;
        const q = s.room[TASK[key].quota];
        if (action !== "finish" && q.left <= 0) {
          hitLimit = true;
          if (rnd() < 0.5) break; // closes the app at the paywall
          for (const k of ["entries", "wishes", "legacy_messages"] as const)
            s.room[k].left = Infinity; // upgrades and carries on
          continue;
        }
        if (action !== "finish") q.left--;
        s.items[key] = [action === "add" && rnd() < 0.3 ? PART : GOOD[key]];
        expect(
          Object.values(s.progress).every((d) => d?.status !== "complete"),
        ).toBe(true);
      }
      longest = Math.max(longest, turns);
      if (hitLimit) paywalled++;
      if (hitLimit && rankSteps(s)[0]) continue; // stopped at the paywall, the only place anyone may stop
      const left2 = viewPlan(s).filter((v) =>
        ["unsorted", "started"].includes(v.standing),
      );
      const allowed = mode === "helper" || mode === "subject" ? 1 : 0;
      expect(left2.length).toBeLessThanOrEqual(allowed);
    }
    expect(longest).toBeLessThan(60);
    expect(paywalled).toBeGreaterThan(2000); // nearly everyone on Free meets it before finishing
  }, 30_000);
});
