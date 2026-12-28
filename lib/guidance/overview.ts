/** "See the whole plan": every part, where it stands, and where it opens. */

import type { Pillar } from "./catalog";
import {
  blockedByRole,
  canMarkWords,
  isCaring,
  viewPlan,
  whoseWords,
  type PlanSnapshot,
  type Standing,
} from "./engine";
import { sectionRoute, sectionRank } from "./routes";

export interface OverviewRow {
  key: string;
  name: string;
  standing: Standing;
  label: string;
  /** Whose words a wish is in, when someone has said */
  note?: string;
  /** Something is written down for someone else, so it can be marked */
  asksWords: boolean;
  route: string;
}

export interface OverviewGroup {
  pillar: Pillar;
  title: string;
  rows: OverviewRow[];
}

export interface Overview {
  /** Complete, or doesn't apply: nothing left to do there */
  settled: number;
  total: number;
  groups: OverviewGroup[];
}

/** The names on the app's own tabs, in the same order. */
const PILLARS: readonly { pillar: Pillar; title: string }[] = [
  { pillar: "important_info", title: "Information" },
  { pillar: "wishes", title: "Wishes" },
  { pillar: "messages", title: "Legacy" },
  { pillar: "family_access", title: "Family" },
];

const LABEL: Record<Standing, string> = {
  complete: "Complete",
  set_aside: "Doesn't apply",
  ready: "Looks ready",
  started: "Started",
  unwritten: "Not written down",
  unreadable: "Locked on this phone",
  find_out: "Not sure",
  todo: "Not yet",
  unsorted: "Not sorted",
};

function wordsNote(key: string, s: PlanSnapshot): string | undefined {
  const words = whoseWords(key, s);
  if (!words) return undefined;
  if (words === "understood") return "A best understanding";
  return isCaring(s) ? `In ${s.name}'s own words` : "In your own words";
}

export function planOverview(s: PlanSnapshot): Overview {
  // A helper can't invite people, so that part isn't theirs to look after.
  const views = viewPlan(s).filter((v) => !blockedByRole(v.task, s));
  return {
    settled: views.filter(
      (v) => v.standing === "complete" || v.standing === "set_aside",
    ).length,
    total: views.length,
    groups: PILLARS.map(({ pillar, title }) => ({
      pillar,
      title,
      rows: views
        .filter((v) => v.task.pillar === pillar)
        .sort((a, b) => sectionRank(a.task.key) - sectionRank(b.task.key))
        .map(({ task, standing }) => ({
          key: task.key,
          name: task.name,
          standing,
          label:
            task.key === "family.access" && standing === "started"
              ? "Invited"
              : LABEL[standing],
          note: wordsNote(task.key, s),
          asksWords: canMarkWords(task.key, s),
          route: sectionRoute(task.key),
        })),
    })).filter((group) => group.rows.length > 0),
  };
}
