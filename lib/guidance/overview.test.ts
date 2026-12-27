import type { ReminderPreferences } from "@/api/preferences";
import { CATALOG } from "./catalog";
import type { PlanSnapshot } from "./engine";
import { planOverview } from "./overview";
import { reminderTime, shouldAskAboutReminders } from "./reminders";
import { formRoute, sectionRank, sectionRoute } from "./routes";

const room = { left: 0 };
const plan = (p: Partial<PlanSnapshot> = {}): PlanSnapshot => ({
  mode: "self",
  progress: {},
  records: {},
  items: {},
  room: {
    entries: room,
    wishes: room,
    legacy_messages: room,
    trusted_contacts: room,
  },
  loaded: true,
  now: "2026-12-27T18:00:00.000Z",
  ...p,
});
const rows = (s: PlanSnapshot) => planOverview(s).groups.flatMap((g) => g.rows);
const label = (key: string, s: PlanSnapshot) =>
  rows(s).find((r) => r.key === key)?.label;

describe("the whole plan", () => {
  it("shows every part exactly once", () => {
    const keys = rows(plan()).map((r) => r.key);
    expect([...keys].sort()).toEqual(CATALOG.map((t) => t.key).sort());
    expect(planOverview(plan())).toMatchObject({
      settled: 0,
      total: CATALOG.length,
    });
  });
  it("follows the app's own tabs and section order", () => {
    const { groups } = planOverview(plan());
    expect(groups.map((g) => g.title)).toEqual([
      "Information",
      "Wishes",
      "Legacy",
      "Family",
    ]);
    for (const g of groups) {
      const ranks = g.rows.map((r) => sectionRank(r.key));
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
      if (g.pillar !== "family_access") expect(ranks).not.toContain(-1);
    }
  });
  it("opens the section's normal screen, never the guided one", () => {
    for (const r of rows(plan())) {
      expect(r.route).not.toContain("guide");
      expect(r.route).not.toContain("isNew");
    }
    expect(sectionRoute("financial")).toMatch(/^\/vault\/[^/]+\/[^/]+$/);
    expect(sectionRoute("family.access")).toBe("/(app)/(tabs)/family");
    expect(formRoute("financial", undefined, "x")).toContain("/guide/");
  });
  it("counts complete and doesn't-apply as settled, and nothing else", () => {
    const s = plan({
      progress: {
        financial: { status: "complete" },
        pets: { status: "not_applicable" },
        insurance: { status: "in_progress" },
      },
      items: {
        financial: [{ metadata: { institution: "Chase" } }],
        property: [{ metadata: {}, completionStatus: "draft" }],
      },
      records: { "digital.email": { answer: "in_place" } },
    });
    expect(planOverview(s).settled).toBe(2);
    expect(label("financial", s)).toBe("Complete");
    expect(label("pets", s)).toBe("Doesn't apply");
    expect(label("property", s)).toBe("Started");
    expect(label("digital.email", s)).toBe("Not written down");
    expect(label("insurance", s)).toBe("Not sorted");
  });
  it("says invited until someone accepts", () => {
    const at = (accessStatus: string) =>
      plan({ items: { "family.access": [{ metadata: { accessStatus } }] } });
    expect(label("family.access", at("pending"))).toBe("Invited");
    expect(label("family.access", at("accepted"))).toBe("Complete");
  });
  it("shows what it can't open as locked, not empty", () => {
    const s = plan({
      items: {
        financial: [
          {
            metadata: {
              isEncrypted: true,
              encrypted: { ct: "a", iv: "b", v: 1 },
            },
          },
        ],
      },
    });
    expect(label("financial", s)).toBe("Locked on this phone");
  });
});

describe("the reminder question", () => {
  const saved: ReminderPreferences = {
    enabled: true,
    frequency: "weekly",
    time_of_day: "evening",
    custom_time: null,
    enabled_at: null,
  };
  const ask = (q: Partial<Parameters<typeof shouldAskAboutReminders>[0]>) =>
    shouldAskAboutReminders({
      asked: false,
      saved,
      permission: "undetermined",
      ...q,
    });
  it("asks once, someone who hasn't settled it", () => {
    expect(ask({})).toBe(true);
    expect(ask({ permission: "denied" })).toBe(true);
    expect(ask({ asked: true })).toBe(false);
  });
  it("leaves people alone who already get them or turned them off", () => {
    expect(ask({ permission: "granted" })).toBe(false);
    expect(ask({ saved: { ...saved, enabled: false } })).toBe(false);
  });
  it("doesn't ask while anything is unknown", () => {
    expect(ask({ saved: undefined })).toBe(false);
    expect(ask({ permission: undefined })).toBe(false);
  });
  it("tells the time that is actually set", () => {
    expect(reminderTime(undefined)).toContain("6");
    expect(reminderTime({ time_of_day: "morning" })).toContain("8");
    expect(reminderTime({ time_of_day: "custom" })).toContain("you chose");
  });
});
