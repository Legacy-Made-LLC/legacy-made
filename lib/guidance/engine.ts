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
  MAX_CARDS,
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
  | "subject" // a plan about me that someone else started and still owns
  | "helper" // their own plan, shared with me as full_edit
  | "viewer"; // their own plan, shared with me as full_view

/** Their own words or choices, or someone's best understanding of them. */
export type WhoseWords = "theirs" | "understood";

export type Answer = "in_place" | "not_yet" | "not_sure";

/**
 * One task's guided-planning record: only the answer and when to offer it
 * again. What someone actually knows goes in the section's own form, so there
 * is one place to look. Stored encrypted in its own progress row
 * (`sortRowKey`), because saving a progress row replaces it whole.
 */
export interface GuideRecord {
  answer?: Answer;
  answeredAt?: string;
  answeredBy?: string;
  /** Times this was offered as a next step and put off */
  skips?: number;
  skippedAt?: string;
  /** Caregiver tapped "Ask" and hasn't come back with an answer */
  askingSince?: string;
  /** Last time they said a finished section is still right */
  checkedAt?: string;
  /** Whose words a wish is in. Only ever set by the person who wrote it down. */
  words?: WhoseWords;
  /** The version of the wish that was marked (its updatedAt) */
  wordsFor?: string;
}

/** The parts of an entry, wish or message the check needs, once decrypted. */
export interface SavedItem {
  /** Pets, devices and messages keep their name here, not in metadata */
  title?: string | null;
  metadata: Record<string, unknown>;
  notes?: string | null;
  completionStatus?: "complete" | "draft";
  files?: number;
  updatedAt?: string;
}

export interface QuotaRoom {
  /** Items left; Infinity when unlimited */
  left: number;
}

export interface PlanSnapshot {
  mode: Mode;
  /** Who the plan is for, on a plan that isn't your own */
  name?: string;
  /** Who can make room on a full plan, when that isn't you */
  owner?: string;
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

/** The forms save a blank name as "Draft", so that isn't a name. */
const named = (i: SavedItem) => !!i.title?.trim() && i.title.trim() !== "Draft";

/** "How to Access" is saved as `notes`, in metadata and on the entry itself. */
const hasAccess = (i: SavedItem) =>
  has(i.metadata, "notes") || !!i.notes?.trim();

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
      (has(i.metadata, "policyNumber", "agentName", "agentPhone") ||
        !!i.files ||
        !!i.notes?.trim()),
    missing: "a policy number, an agent, a photo or a note",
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
    ok: (i) => named(i) && has(i.metadata, "designatedCaretaker"),
    missing: "who would care for them",
  },
  "digital.email": {
    ok: (i) => (named(i) || has(i.metadata, "username")) && hasAccess(i),
    missing: "how someone would get in",
  },
  "digital.passwords": {
    ok: (i) => hasAccess(i),
    missing: "where passwords are kept",
  },
  "digital.devices": {
    ok: (i) => (named(i) || has(i.metadata, "service")) && hasAccess(i),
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
  | "started" // something saved, not yet usable
  | "unwritten" // "taken care of", but nothing here says so
  | "unreadable" // saved, but this device can't open it
  | "find_out" // not sure
  | "todo" // not yet
  | "unsorted";

export type Flag =
  | "set_aside_but_saved" // doesn't apply, yet items exist
  | "complete_but_empty"; // marked complete, nothing saved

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
      evidence.level === "none" ? "complete_but_empty" : undefined,
    );
  if (evidence.level === "unreadable") return out("unreadable");
  // Access counts as done when someone accepts; there is no manual status for it.
  if (key === "family.access" && evidence.level === "usable")
    return out("complete");
  if (evidence.level === "usable") return out("ready");
  if (evidence.level === "started") return out("started");
  if (record?.answer === "in_place") return out("unwritten");
  if (record?.answer === "not_sure") return out("find_out");
  if (record?.answer === "not_yet") return out("todo");
  return out("unsorted");
}

export const viewPlan = (s: PlanSnapshot) =>
  CATALOG.map((t) => viewTask(t.key, s));

/** Someone could act on this today. */
export const isHelpful = (v: TaskView) =>
  v.standing === "ready" || (v.standing === "complete" && !v.flag);

// ── 3. Which cards to show ──────────────────────────────────────────────────

export interface Deck {
  id: DeckId;
  title: string;
  sensitive: boolean;
  keys: string[];
}

/** Same bar as the sensitive sets, for suggesting a sensitive step. */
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

/** Planning for someone else, so the cards use that person's name. */
export const isCaring = (s: PlanSnapshot) =>
  s.mode === "dependent" || s.mode === "helper" || s.mode === "viewer";

const canEdit = (s: PlanSnapshot) => guideStatus(s) === "active";

/**
 * Which set a card belongs to for this person. Sign-up may already have a
 * first contact, so that card is never asked and email takes its place:
 * everyone's first set is three cards.
 */
const deckOf = (t: CatalogTask, s: PlanSnapshot): DeckId =>
  t.key === "digital.email" &&
  !s.records["contacts.primary"]?.answer &&
  readEvidence("contacts.primary", s.items["contacts.primary"]).count > 0
    ? "first"
    : t.deck;

/** Only unanswered cards. Anything saved, sorted, complete or set aside is left out. */
export function buildDeck(id: DeckId, s: PlanSnapshot): Deck {
  const keys = canEdit(s)
    ? CATALOG.filter(
        (t) =>
          deckOf(t, s) === id &&
          viewTask(t.key, s).standing === "unsorted" &&
          !blockedByRole(t, s),
      ).map((t) => t.key)
    : [];
  return { id, title: DECKS[id].title, sensitive: DECKS[id].sensitive, keys };
}

/**
 * Two "Not yet" answers in a set and nothing else: stop asking and offer one
 * step. More questions wouldn't change the suggestion, only how it feels.
 */
export function enoughForNow(id: DeckId, s: PlanSnapshot): boolean {
  const answers = CATALOG.filter((t) => deckOf(t, s) === id)
    .map((t) => s.records[t.key]?.answer)
    .filter(Boolean);
  return answers.length >= 2 && answers.every((a) => a === "not_yet");
}

/** Only the owner can invite people (API rule today). */
export const blockedByRole = (t: CatalogTask, s: PlanSnapshot) =>
  (s.mode === "helper" || s.mode === "subject") && t.pillar === "family_access";

export function nextDeck(s: PlanSnapshot): Deck | null {
  const helpful = viewPlan(s).filter(isHelpful).length;
  const pick = (ready: (id: DeckId) => boolean): Deck | null => {
    const skipped: Deck[] = [];
    for (const id of DECK_ORDER) {
      const deck = buildDeck(id, s);
      if (deck.keys.length === 0 || !ready(id)) continue;
      if (!enoughForNow(id, s)) return deck;
      skipped.push(deck);
    }
    // Cards left behind by stopping early come back together, once the rest are done.
    const same = skipped.filter((d) => d.sensitive === skipped[0].sensitive);
    return skipped.length > 0
      ? {
          id: same[0].id,
          title: "A few we skipped",
          sensitive: same[0].sensitive,
          keys: same.flatMap((d) => d.keys).slice(0, MAX_CARDS),
        }
      : null;
  };
  // Nothing lighter is left to do or to ask, so offer a heavier deck rather than claim it's all done.
  return (
    pick((id) => helpful >= DECKS[id].after) ??
    (rankSteps(s).length === 0 ? pick(() => true) : null)
  );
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

// ── 5. What to do next ──────────────────────────────────────────────────────

export type Action =
  | "finish" // complete something already started
  | "add" // open the section's own form
  | "ask" // have the conversation (someone else's plan)
  | "check" // go and look (your own plan)
  | "share"; // invite someone

export interface NextStep {
  key: string;
  action: Action;
  score: number;
  /**
   * The plan's limit is used up, so this needs a paid plan. The owner sees the
   * paywall; anyone else is told the plan is full.
   */
  needsRoom?: true;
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
  const caring = s.mode === "dependent" || s.mode === "helper";
  const theirVoice =
    caring && (v.task.pillar === "wishes" || v.task.pillar === "messages");
  const roomLeft = s.room[v.task.quota].left > 0;
  if (v.task.pillar === "family_access") {
    if (blockedByRole(v.task, s) || v.standing === "started" || !roomLeft)
      return null; // waiting on them, or nobody left to add
    return ["todo", "find_out", "unwritten"].includes(v.standing)
      ? "share"
      : null;
  }
  switch (v.standing) {
    case "unwritten":
      return "add";
    case "started":
      return "finish";
    case "find_out":
      return caring ? "ask" : "check";
    case "todo":
      return theirVoice ? "ask" : "add";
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
    const needsRoom = action === "add" && s.room[v.task.quota].left <= 0;
    if (v.standing === "unwritten") score += 12; // a minute turns what one person knows into help
    if (needsRoom) score -= 30; // offer what they can still do first, without hiding the rest
    if (action === "finish") score += 10;
    if (s.mode === "dependent" || s.mode === "helper")
      score += CARE_BOOST[key] ?? 0;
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
    if (isWaitingToAsk(key, s)) score -= 50; // give the conversation time
    steps.push({
      key,
      action,
      score: Math.round(score),
      reason: NEED_REASON[need],
      ...(needsRoom && { needsRoom }),
    });
  }
  return steps.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
}

/**
 * "I'll ask soon" waits a week for an answer. Once something is written down
 * the wait is over, and finishing it can be offered straight away.
 */
export const isWaitingToAsk = (key: string, s: PlanSnapshot): boolean => {
  const asked = s.records[key]?.askingSince;
  return (
    !!asked &&
    daysBetween(asked, s.now) < 7 &&
    viewTask(key, s).standing !== "started"
  );
};

/** Put off for now: skipped in the last two weeks, or a conversation started this week. */
export function isSnoozed(step: NextStep, s: PlanSnapshot): boolean {
  const r = s.records[step.key];
  return (
    (!!r?.skippedAt && daysBetween(r.skippedAt, s.now) < 14) ||
    isWaitingToAsk(step.key, s)
  );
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
    .filter((v) => isHelpful(v) && !blockedByRole(v.task, s))
    .map((v) => helpsText(v.task, s));

/**
 * On someone else's plan, sign-up can save a backup under Primary Contacts
 * when the caregiver takes the lead. A contact nobody marked "Contact first"
 * may be that backup, so don't promise it's who to call first.
 */
const mayBeBackup = (s: PlanSnapshot) =>
  isCaring(s) &&
  !(s.items["contacts.primary"] ?? []).some(
    (i) => i.metadata.isPrimary === true,
  );

/** Finishes "...would now know". */
export function helpsText(t: CatalogTask, s: PlanSnapshot): string {
  if (t.key === "contacts.primary" && mayBeBackup(s)) return "who can step in";
  return isCaring(s)
    ? t.helps.replace("you wanted", `${s.name} wanted`)
    : t.helps;
}

/**
 * Whose words a wish is in, or null when nobody has said. A mark belongs to
 * the version it was made for: once the wish is edited, it no longer counts.
 */
export function whoseWords(key: string, s: PlanSnapshot): WhoseWords | null {
  const r = s.records[key];
  if (TASK[key].pillar !== "wishes" || !r?.words || !r.wordsFor) return null;
  return s.items[key]?.[0]?.updatedAt === r.wordsFor ? r.words : null;
}

/** A wish written down on someone else's plan, that this phone can open. */
export function canMarkWords(key: string, s: PlanSnapshot): boolean {
  const { level } = readEvidence(key, s.items[key]);
  return (
    canEdit(s) &&
    isCaring(s) &&
    TASK[key].pillar === "wishes" &&
    (level === "started" || level === "usable")
  );
}

/** Things that change often are worth a look twice a year, the rest yearly. */
const CHANGES_OFTEN = new Set([
  "contacts.primary",
  "contacts.backup",
  "people",
  "financial",
  "insurance",
]);
const checkEvery = (t: CatalogTask): number | null =>
  t.pillar === "messages" || t.pillar === "family_access"
    ? null // a message doesn't go out of date
    : CHANGES_OFTEN.has(t.key)
      ? 180
      : 365;

/**
 * When someone last looked after a section: finished it, said it's still
 * right, or edited something in it. Null when there's no date to go by.
 */
export function lastChecked(key: string, s: PlanSnapshot): string | null {
  const dates = [
    s.progress[key]?.completedAt,
    s.records[key]?.checkedAt,
    ...(s.items[key] ?? []).map((i) => i.updatedAt),
  ].filter((at): at is string => !!at && !Number.isNaN(Date.parse(at)));
  return dates.reduce<string | null>(
    (latest, at) =>
      latest === null || Date.parse(at) > Date.parse(latest) ? at : latest,
    null,
  );
}

/**
 * Sections worth a second look, longest ago first. Three at most. Counts what
 * is saved and usable too, since many people never tap "Mark complete".
 */
export function dueForReview(s: PlanSnapshot): string[] {
  if (!canEdit(s)) return [];
  return viewPlan(s)
    .filter(isHelpful)
    .map((v) => ({
      key: v.task.key,
      every: checkEvery(v.task),
      at: lastChecked(v.task.key, s),
      putOff: s.records[v.task.key]?.skippedAt,
    }))
    .filter(
      (x): x is typeof x & { at: string } =>
        x.every !== null &&
        x.at !== null &&
        daysBetween(x.at, s.now) >= x.every &&
        !(x.putOff && daysBetween(x.putOff, s.now) < 14),
    )
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(0, MAX_CARDS)
    .map((x) => x.key);
}

// ── 6. The one card on Home ─────────────────────────────────────────────────

/**
 * Replaces "Continue where you left off". Always the same spot, always one
 * thing to do. Opens nothing by itself: the person taps when they're ready.
 */
export type HomeCard =
  | { kind: "loading" | "resting" | "view_only" | "done" }
  | { kind: "backup" } // the app's existing prompt; losing access is worse than losing your place
  | { kind: "review"; ready: number } // already used the app: show what's here before asking anything
  | { kind: "begin"; deck: Deck } // nothing sorted yet
  | { kind: "resume"; deck: Deck; left: number; mine: boolean } // stopped partway through a deck
  | { kind: "finish"; step: NextStep } // something half saved
  | { kind: "step"; step: NextStep } // the best next thing from the cards so far
  | { kind: "check_in"; keys: string[] } // finished a while ago: still right?
  | { kind: "next_deck"; deck: Deck } // that chunk is finished
  | { kind: "waiting"; count: number }; // only things they chose to put off

export interface HomeCardInput {
  /** From the app's existing useKeyBackupNudge */
  backupDue?: boolean;
  /** They've been shown what was already saved */
  reviewed?: boolean;
  /** Who is looking, so nobody is told they left off where someone else did */
  viewer?: string;
}

export function homeCard(s: PlanSnapshot, o: HomeCardInput = {}): HomeCard {
  const status = guideStatus(s);
  if (status !== "active") return { kind: status };
  if (o.backupDue) return { kind: "backup" };

  const sorted = (key: string) =>
    !!s.records[key]?.answer || s.progress[key]?.status === "not_applicable";
  const deck = nextDeck(s);
  const steps = rankSteps(s);

  if (!CATALOG.some((t) => sorted(t.key))) {
    const ready = readyToComplete(s).length;
    if (!o.reviewed && (ready >= 2 || conflicts(s).length > 0))
      return { kind: "review", ready };
    if (deck) return { kind: "begin", deck };
  }
  if (deck && !enoughForNow(deck.id, s)) {
    const done = CATALOG.filter(
      (t) => deckOf(t, s) === deck.id && sorted(t.key),
    );
    if (done.length > 0) {
      const last = done
        .map((t) => s.records[t.key])
        .filter((r) => r?.answeredAt)
        .sort(
          (a, b) => Date.parse(b!.answeredAt!) - Date.parse(a!.answeredAt!),
        )[0];
      return {
        kind: "resume",
        deck,
        left: deck.keys.length,
        mine: !last?.answeredBy || !o.viewer || last.answeredBy === o.viewer,
      };
    }
  }
  const now = steps.filter((x) => !isSnoozed(x, s));
  const half = now.find((x) => x.action === "finish");
  if (half) return { kind: "finish", step: half };
  if (now[0]) return { kind: "step", step: now[0] };
  const due = dueForReview(s);
  if (due.length > 0) return { kind: "check_in", keys: due };
  if (deck) return { kind: "next_deck", deck };
  return steps.length > 0
    ? { kind: "waiting", count: steps.length }
    : { kind: "done" };
}

// ── 7. Who counts toward the trusted-contact limit ─────────────────────────

/** The parts of a trusted_contacts row the limit needs. */
export interface PlanContact {
  accessStatus: string;
  /** Proposed column: this invitation is for the person the plan is about */
  isPlanSubject?: boolean;
}

/** Pending and accepted people hold a spot. The plan's own subject never does. */
export const contactsCounted = (contacts: PlanContact[]) =>
  contacts.filter(
    (c) => ["pending", "accepted"].includes(c.accessStatus) && !c.isPlanSubject,
  ).length;

/** One subject per plan, and only on a plan made for someone else. */
export const canInviteSubject = (
  planType: "self" | "dependent",
  contacts: PlanContact[],
) =>
  planType === "dependent" &&
  !contacts.some(
    (c) => c.isPlanSubject && ["pending", "accepted"].includes(c.accessStatus),
  );

// ── 8. Whether to send a reminder ───────────────────────────────────────────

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
