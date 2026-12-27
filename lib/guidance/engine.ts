/**
 * Legacy Guided Planning System: the decisions, with no React and no network.
 *
 * Rules this file enforces
 * 1. A swipe is a claim. It never marks a task complete.
 * 2. What's actually saved outranks what was swiped.
 * 3. Only the person marks something complete. The system may suggest it.
 * 4. "Doesn't apply" is the app's existing not_applicable status, and never
 *    hides something already saved without asking.
 *
 * 5. No cards until everything needed has loaded and can be read. "Couldn't
 *    load" must never look like "nothing saved".
 *
 * All comparing happens on the device: entries are end-to-end encrypted, so
 * the server cannot do it.
 */

import type { TaskProgressData } from "@/api/types";
import {
  CATALOG,
  DECKS,
  DECK_ORDER,
  TASK,
  type CatalogTask,
  type DeckId,
  type Need,
  type QuotaKey,
} from "./catalog";

// ── Inputs ──────────────────────────────────────────────────────────────────

/** Whose plan this is, from the reader's side. */
export type Mode =
  | "self" // my own plan
  | "dependent" // a plan I own for someone else (plan_type 'dependent')
  | "helper" // their own plan, shared with me as full_edit
  | "viewer"; // their own plan, shared with me as full_view

export type Answer = "in_place" | "not_yet" | "not_sure";

/** Where to find something, without writing the thing itself down. */
export interface Pointer {
  how: "where" | "who";
  text: string;
}

/**
 * One task's guided-planning record.
 *
 * Stored encrypted as two progress rows, because saving a row replaces it
 * whole: `lgps.sort.<task>` (everything but the pointer) and
 * `lgps.note.<task>` (the pointer). Two people sorting at once can then
 * change each other's answer, but never erase each other's note.
 */
export interface GuideRecord {
  answer?: Answer;
  answeredAt?: string;
  answeredBy?: string;
  pointer?: Pointer;
  /** Times this was offered as a next step and put off */
  skips?: number;
  skippedAt?: string;
  /** Caregiver tapped "Ask" and hasn't come back with an answer */
  askingSince?: string;
}

/** The parts of an entry, wish or message the check needs, once decrypted. */
export interface SavedItem {
  metadata: Record<string, unknown>;
  notes?: string | null;
  completionStatus?: "complete" | "draft";
  files?: number;
}

export interface QuotaRoom {
  /** Items left; Infinity when unlimited */
  left: number;
}

export interface PlanSnapshot {
  mode: Mode;
  progress: Record<string, TaskProgressData | undefined>;
  records: Record<string, GuideRecord | undefined>;
  items: Record<string, SavedItem[] | undefined>;
  room: Record<QuotaKey, QuotaRoom>;
  /** The last thing worked on, so two heavy topics never come back to back */
  lastKey?: string;
  /**
   * Progress, records, items and limits have all loaded for THIS plan, and its
   * key is ready. Anything less shows nothing.
   */
  loaded: boolean;
  /** The person this plan is for has died */
  passed?: boolean;
  now: string;
}

// ── 1. What is really saved? ────────────────────────────────────────────────

export type EvidenceLevel = "none" | "started" | "usable" | "unreadable";

export interface Evidence {
  level: EvidenceLevel;
  count: number;
  /** What would make it usable, in plain words */
  missing?: string;
}

const has = (m: Record<string, unknown>, ...keys: string[]) =>
  keys.some((k) => {
    const x = m[k];
    return Array.isArray(x)
      ? x.length > 0
      : typeof x === "string"
        ? x.trim() !== ""
        : x != null && x !== false;
  });

/**
 * "Could someone act on this?" per task. Deliberately looser than "every
 * field is filled in", and sometimes stricter than what a form requires.
 */
const CHECK: Record<
  string,
  { ok: (i: SavedItem) => boolean; missing: string }
> = {
  "contacts.primary": {
    ok: (i) =>
      has(i.metadata, "firstName") && has(i.metadata, "phone", "email"),
    missing: "a phone number or email",
  },
  "contacts.backup": {
    ok: (i) =>
      has(i.metadata, "firstName") && has(i.metadata, "phone", "email"),
    missing: "a phone number or email",
  },
  people: {
    ok: (i) =>
      has(i.metadata, "firstName") &&
      has(i.metadata, "phone", "email", "reason"),
    missing: "a way to reach them",
  },
  financial: {
    ok: (i) => has(i.metadata, "institution"),
    missing: "the bank or institution",
  },
  insurance: {
    ok: (i) =>
      has(i.metadata, "provider") &&
      (has(i.metadata, "policyNumber", "agentName", "agentPhone") || !!i.files),
    missing: "a policy number, an agent or a photo",
  },
  "documents.legal": {
    ok: (i) => has(i.metadata, "location") || !!i.files,
    missing: "where it's kept, or a copy",
  },
  "documents.other": {
    ok: (i) => has(i.metadata, "location") || !!i.files,
    missing: "where it's kept, or a copy",
  },
  property: {
    ok: (i) => has(i.metadata, "addressDescription"),
    missing: "an address or description",
  },
  pets: {
    ok: (i) =>
      has(i.metadata, "name") && has(i.metadata, "designatedCaretaker"),
    missing: "who would care for them",
  },
  "digital.email": {
    ok: (i) =>
      has(i.metadata, "username", "accountName") &&
      has(i.metadata, "accessNotes"),
    missing: "how someone would get in",
  },
  "digital.passwords": {
    ok: (i) => has(i.metadata, "accessNotes"),
    missing: "where passwords are kept",
  },
  "digital.devices": {
    ok: (i) =>
      has(i.metadata, "service", "accountName") &&
      has(i.metadata, "accessNotes"),
    missing: "how someone would get in",
  },
  "digital.social": {
    ok: (i) => has(i.metadata, "service"),
    missing: "which account",
  },
  "wishes.carePrefs.whatMatters": {
    ok: (i) => has(i.metadata, "values"),
    missing: "one or more values",
  },
  "wishes.carePrefs.qualityOfLife": {
    ok: (i) => has(i.metadata, "conditions"),
    missing: "one or more choices",
  },
  "wishes.carePrefs.comfortVsTreatment": {
    ok: (i) => has(i.metadata, "preference"),
    missing: "an overall preference",
  },
  "wishes.carePrefs.advanceDirective": {
    ok: (i) =>
      has(i.metadata, "proxyName") ||
      (i.metadata.hasDirective === "yes" &&
        (has(i.metadata, "location") || !!i.files)),
    missing: "who would speak for care, or where the document is",
  },
  "wishes.endOfLife.setting": {
    ok: (i) => has(i.metadata, "preferredSetting"),
    missing: "a preferred place",
  },
  "wishes.endOfLife.afterDeath": {
    ok: (i) => has(i.metadata, "disposition"),
    missing: "a preference",
  },
  "wishes.endOfLife.service": {
    ok: (i) => has(i.metadata, "serviceType"),
    missing: "a type of gathering",
  },
  "wishes.endOfLife.organDonation": {
    ok: (i) =>
      has(i.metadata, "decision") && i.metadata.decision !== "undecided",
    missing: "a decision",
  },
  "wishes.values.lovedOnesKnow": {
    ok: (i) => has(i.metadata, "gratitude", "regrets", "wisdom", "memories"),
    missing: "a few words",
  },
  "wishes.values.faith": {
    ok: (i) => has(i.metadata, "tradition", "rituals"),
    missing: "a tradition",
  },
  "wishes.values.hardSituations": {
    ok: (i) => has(i.metadata, "decisionMaker", "disagreements"),
    missing: "who should decide",
  },
  "messages.people": {
    ok: (i) =>
      has(i.metadata, "recipientName") &&
      (has(i.metadata, "writtenMessage") || !!i.files),
    missing: "the message itself",
  },
  "messages.story": {
    ok: (i) => has(i.metadata, "writtenStory") || !!i.files,
    missing: "a story or video",
  },
  "messages.future": {
    ok: (i) =>
      has(i.metadata, "occasion") &&
      (has(i.metadata, "writtenMessage") || !!i.files),
    missing: "the message itself",
  },
  "family.access": {
    ok: (i) => i.metadata.accessStatus === "accepted",
    missing: "their acceptance",
  },
};

export function readEvidence(key: string, items: SavedItem[] = []): Evidence {
  const check = CHECK[key];
  if (!check || items.length === 0) return { level: "none", count: 0 };
  // Still encrypted: something is there, so never treat it as missing.
  if (items.some((i) => i.metadata.isEncrypted === true))
    return { level: "unreadable", count: items.length };
  if (items.some((i) => i.completionStatus !== "draft" && check.ok(i)))
    return { level: "usable", count: items.length };
  const finishedFields = items.some(check.ok);
  return {
    level: "started",
    count: items.length,
    missing: finishedFields ? "a final look at your draft" : check.missing,
  };
}

// ── 2. Answer + saved info + status = where this task stands ────────────────

export type Standing =
  | "complete" // the person said so
  | "set_aside" // doesn't apply
  | "ready" // saved info is usable, not marked complete
  | "pointer" // they told us where to look
  | "started" // something saved, not yet usable
  | "unwritten" // "taken care of", but nothing here says so
  | "unreadable" // saved, but this device can't open it
  | "find_out" // not sure
  | "todo" // not yet
  | "unsorted";

export type Flag =
  | "set_aside_but_saved" // doesn't apply, yet items exist
  | "complete_but_empty"; // marked complete, nothing saved or pointed to

export interface TaskView {
  task: CatalogTask;
  standing: Standing;
  evidence: Evidence;
  flag?: Flag;
}

export function viewTask(key: string, s: PlanSnapshot): TaskView {
  const task = TASK[key];
  const evidence = readEvidence(key, s.items[key]);
  const record = s.records[key];
  const status = s.progress[key]?.status;
  const pointed = !!record?.pointer?.text.trim();
  const out = (standing: Standing, flag?: Flag): TaskView => ({
    task,
    standing,
    evidence,
    flag,
  });

  if (status === "not_applicable")
    return out(
      "set_aside",
      evidence.count > 0 ? "set_aside_but_saved" : undefined,
    );
  if (status === "complete")
    return out(
      "complete",
      evidence.level === "none" && !pointed ? "complete_but_empty" : undefined,
    );
  if (evidence.level === "unreadable") return out("unreadable");
  // Access counts as done when someone accepts; there is no manual status for it.
  if (key === "family.access" && evidence.level === "usable")
    return out("complete");
  if (evidence.level === "usable") return out("ready");
  if (evidence.level === "started") return out("started");
  if (pointed) return out("pointer");
  if (record?.answer === "in_place") return out("unwritten");
  if (record?.answer === "not_sure") return out("find_out");
  if (record?.answer === "not_yet") return out("todo");
  return out("unsorted");
}

export const viewPlan = (s: PlanSnapshot) =>
  CATALOG.map((t) => viewTask(t.key, s));

/** Someone could act on this today. */
export const isHelpful = (v: TaskView) =>
  v.standing === "ready" ||
  v.standing === "pointer" ||
  (v.standing === "complete" && !v.flag);

// ── 3. Which cards to show ──────────────────────────────────────────────────

export interface Deck {
  id: DeckId;
  title: string;
  sensitive: boolean;
  keys: string[];
}

/** Helpful things in place before a sensitive deck is suggested unasked. */
export const TRUST_BEFORE_SENSITIVE = 5;

export type GuideStatus = "loading" | "view_only" | "resting" | "active";

/** Check this first: an empty deck means "all sorted" only when "active". */
export const guideStatus = (s: PlanSnapshot): GuideStatus =>
  s.passed
    ? "resting"
    : s.mode === "viewer"
      ? "view_only"
      : s.loaded
        ? "active"
        : "loading";

const canEdit = (s: PlanSnapshot) => guideStatus(s) === "active";

/** Only unanswered cards. Anything saved, sorted, complete or set aside is left out. */
export function buildDeck(id: DeckId, s: PlanSnapshot): Deck {
  const keys = canEdit(s)
    ? CATALOG.filter(
        (t) =>
          t.deck === id &&
          viewTask(t.key, s).standing === "unsorted" &&
          !blockedByRole(t, s),
      ).map((t) => t.key)
    : [];
  return { id, title: DECKS[id].title, sensitive: DECKS[id].sensitive, keys };
}

/** Helpers can't invite people to a plan they don't own (API rule today). */
const blockedByRole = (t: CatalogTask, s: PlanSnapshot) =>
  s.mode === "helper" && t.pillar === "family_access";

export function nextDeck(s: PlanSnapshot): Deck | null {
  const helpful = viewPlan(s).filter(isHelpful).length;
  for (const id of DECK_ORDER) {
    const deck = buildDeck(id, s);
    if (deck.keys.length === 0) continue;
    if (deck.sensitive && helpful < TRUST_BEFORE_SENSITIVE) continue;
    return deck;
  }
  return null;
}

// ── 4. What a swipe does ────────────────────────────────────────────────────

/** Two swipes, two quiet buttons. The same four for every role. */
export type Swipe = "right" | "left" | "unsure" | "aside";

export interface SwipeResult {
  record?: GuideRecord;
  /** Only ever set for "Doesn't apply" */
  progress?: TaskProgressData;
  /** Put these back exactly on Undo */
  undo: { record?: GuideRecord; progress?: TaskProgressData };
  /** Ask before going on */
  confirm?: "has_saved_items" | "cannot_set_aside";
}

export function swipe(
  key: string,
  dir: Swipe,
  s: PlanSnapshot,
  by: string,
): SwipeResult {
  const prev = s.records[key] ?? {};
  const undo = { record: s.records[key], progress: s.progress[key] };
  if (dir === "aside") {
    if (!TASK[key].skippable) return { undo, confirm: "cannot_set_aside" };
    if ((s.items[key]?.length ?? 0) > 0)
      return { undo, confirm: "has_saved_items" };
    return {
      undo,
      progress: { status: "not_applicable", notApplicableAt: s.now },
    };
  }
  const answer: Answer =
    dir === "right" ? "in_place" : dir === "left" ? "not_yet" : "not_sure";
  return {
    undo,
    record: { ...prev, answer, answeredAt: s.now, answeredBy: by },
  };
}

export const sortRowKey = (task: string) => `lgps.sort.${task}`;
export const noteRowKey = (task: string) => `lgps.note.${task}`;

/** Split for saving. Write only the row that changed. */
export function toRows(r: GuideRecord): {
  sort: Omit<GuideRecord, "pointer">;
  note?: Pointer;
} {
  const { pointer, ...sort } = r;
  return { sort, note: pointer };
}

export const fromRows = (
  sort?: Omit<GuideRecord, "pointer">,
  note?: Pointer,
): GuideRecord | undefined =>
  sort || note ? { ...sort, ...(note && { pointer: note }) } : undefined;

// ── 5. What to do next ──────────────────────────────────────────────────────

export type Action =
  | "note" // say where to find it: one line, no entry used
  | "finish" // complete something already started
  | "add" // open the existing form
  | "ask" // have the conversation (someone else's plan)
  | "check" // go and look (your own plan)
  | "share"; // invite someone

export interface NextStep {
  key: string;
  action: Action;
  score: number;
  /** Plain-language reason, safe to show */
  reason: string;
}

const NEED_POINTS: Record<Need, number> = {
  emergency: 80,
  hours: 90,
  days: 70,
  weeks: 55,
  lasting: 30,
};

const NEED_REASON: Record<Need, string> = {
  emergency: "Needed if someone can't speak for themselves",
  hours: "Needed in the first hours",
  days: "Needed in the first days",
  weeks: "Needed in the first weeks",
  lasting: "Treasured for years",
};

/** Things that make other things possible. */
const FOUNDATION: Record<string, number> = {
  "contacts.primary": 25,
  "digital.email": 10,
  "documents.legal": 6,
  financial: 24,
  insurance: 15,
  "contacts.backup": -14,
  property: -8,
};

/** A caregiver is likelier to need these at a hospital or a bank. */
const CARE_BOOST: Record<string, number> = {
  "wishes.carePrefs.advanceDirective": 8,
  insurance: 12,
  "documents.legal": 8,
  "digital.social": -10,
};

const DAY = 86_400_000;
const daysBetween = (a: string, b: string) =>
  (Date.parse(b) - Date.parse(a)) / DAY;

function pickAction(v: TaskView, s: PlanSnapshot): Action | null {
  const caring = s.mode !== "self";
  const theirVoice =
    caring && (v.task.pillar === "wishes" || v.task.pillar === "messages");
  const roomLeft = s.room[v.task.quota].left > 0;
  if (v.task.pillar === "family_access") {
    if (blockedByRole(v.task, s) || v.standing === "started" || !roomLeft)
      return null; // waiting on them, or no slot
    return ["todo", "find_out", "unwritten"].includes(v.standing)
      ? "share"
      : null;
  }
  switch (v.standing) {
    case "unwritten":
      return v.task.claim === "entry" && roomLeft ? "add" : "note";
    case "started":
      return "finish";
    case "find_out":
      return caring ? "ask" : "check";
    case "todo":
      return theirVoice ? "ask" : roomLeft ? "add" : "note";
    default:
      return null;
  }
}

/**
 * Next steps, best first. The score is internal: people see one step and a
 * plain reason, never a number.
 */
export function rankSteps(s: PlanSnapshot): NextStep[] {
  if (!canEdit(s)) return [];
  const views = viewPlan(s);
  const helpful = views.filter(isHelpful).length;
  const steps: NextStep[] = [];

  for (const v of views) {
    const action = pickAction(v, s);
    if (!action) continue;
    const { key, need, deck, minutes } = v.task;
    const r = s.records[key];
    let score = NEED_POINTS[need] + (FOUNDATION[key] ?? 0) - minutes;
    if (action === "note") score += 12; // a minute turns what one person knows into help
    if (action === "finish") score += 10;
    if (s.mode !== "self") score += CARE_BOOST[key] ?? 0;
    if (key === "family.access") score += helpful >= 3 ? 20 : -45; // share once there's something to share
    if (DECKS[deck].sensitive && helpful < TRUST_BEFORE_SENSITIVE) score -= 60;
    if (
      s.lastKey &&
      DECKS[TASK[s.lastKey].deck].sensitive &&
      DECKS[deck].sensitive
    )
      score -= 35;
    // "I don't have a will yet" shouldn't be answered with "add your will"
    if (key === "documents.legal" && v.standing === "todo") score -= 14;
    if (r?.skips) {
      const cooling = r.skippedAt
        ? Math.max(0, 1 - daysBetween(r.skippedAt, s.now) / 14)
        : 0;
      score -= 40 * cooling + 8 * Math.min(r.skips, 3);
    }
    if (r?.askingSince && daysBetween(r.askingSince, s.now) < 7) score -= 50; // give the conversation time
    steps.push({
      key,
      action,
      score: Math.round(score),
      reason: NEED_REASON[need],
    });
  }
  return steps.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
}

/** Saved info looks usable. Offer "Mark complete"; never do it silently. */
export const readyToComplete = (s: PlanSnapshot) =>
  canEdit(s)
    ? viewPlan(s)
        .filter((v) => v.standing === "ready")
        .map((v) => v.task.key)
    : [];

/** Things that contradict each other, to raise gently and one at a time. */
export const conflicts = (s: PlanSnapshot) =>
  canEdit(s) ? viewPlan(s).filter((v) => v.flag) : [];

export const nowHelps = (s: PlanSnapshot) =>
  viewPlan(s)
    .filter(isHelpful)
    .map((v) => v.task.helps);

/** A long-finished plan gets a light check-in, not a new to-do list. */
export function dueForReview(s: PlanSnapshot, everyDays = 180): string[] {
  if (!canEdit(s)) return [];
  return viewPlan(s)
    .filter((v) => v.standing === "complete" && !v.flag)
    .filter((v) => {
      const at = s.progress[v.task.key]?.completedAt;
      return !!at && daysBetween(at, s.now) >= everyDays;
    })
    .map((v) => v.task.key);
}

// ── 6. Whether to send a reminder ───────────────────────────────────────────

export interface NudgeInput {
  enabled: boolean;
  hasDevice: boolean;
  /** The person's own choice: 7, 14 or 30 */
  everyDays: number;
  daysSinceSent: number | null;
  daysSinceActive: number;
  /** Reminders sent since they last opened the app */
  unopened: number;
  /** Every plan they could act on is paused */
  paused: boolean;
}

export type NudgeDecision =
  | { send: true; everyDays: number }
  | {
      send: false;
      why: "off" | "no_device" | "paused" | "active" | "resting" | "too_soon";
    };

/** Quiet by design: fewer reminders the more they go unopened, then none. */
export function decideNudge(n: NudgeInput): NudgeDecision {
  if (!n.enabled) return { send: false, why: "off" };
  if (!n.hasDevice) return { send: false, why: "no_device" };
  if (n.paused) return { send: false, why: "paused" };
  if (n.unopened >= 6) return { send: false, why: "resting" };
  if (n.daysSinceActive < 2) return { send: false, why: "active" };
  const everyDays = Math.min(
    60,
    n.everyDays * (n.unopened >= 4 ? 4 : n.unopened >= 2 ? 2 : 1),
  );
  if (n.daysSinceSent !== null && n.daysSinceSent < everyDays)
    return { send: false, why: "too_soon" };
  return { send: true, everyDays };
}

export const say = (text: string, name: string) => text.replaceAll("{n}", name);
