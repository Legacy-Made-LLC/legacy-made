/**
 * The words on the guided screens. Two written versions, one for your own
 * plan and one that uses the name of the person you're helping.
 */

import { TASK, type Voice } from "./catalog";
import {
  isCaring,
  say,
  viewTask,
  type HomeCard,
  type NextStep,
  type PlanSnapshot,
} from "./engine";
import type { StepState } from "./path";
import { atStart, NO_NAME } from "./person";

const NUMBER = ["No", "One", "Two", "Three"];
const lower = (n: number) => (NUMBER[n] ?? String(n)).toLowerCase();

/** A section's card and step, worded for whoever is looking. */
export function voice(key: string, s: PlanSnapshot): Voice {
  const task = TASK[key];
  if (!isCaring(s)) return task.self;
  const { q, hint, step, why } = task.care;
  const name = s.name ?? NO_NAME;
  return {
    q: say(q, name),
    hint: say(hint, name),
    step: say(step, name),
    why: say(why, name),
  };
}

export interface StepWords {
  title: string;
  why: string;
  reason: string;
}

export function stepWords(step: NextStep, s: PlanSnapshot): StepWords {
  const task = TASK[step.key];
  const caring = isCaring(s);
  const words = voice(step.key, s);
  const reason = step.needsRoom
    ? `${step.reason}. ${roomNote(s)}`
    : step.reason;
  switch (step.action) {
    case "finish": {
      const missing = viewTask(step.key, s).evidence.missing;
      return {
        title: `Finish ${task.name}`,
        why: missing ? `It just needs ${missing}.` : words.why,
        reason,
      };
    }
    case "ask":
      return {
        title:
          task.pillar === "important_info"
            ? `Ask ${s.name} about ${task.name.toLowerCase()}`
            : words.step,
        why:
          s.records[step.key]?.answer === "not_sure"
            ? "Not being sure is normal. We'll help you bring it up."
            : words.why,
        reason,
      };
    case "check":
      return {
        title: `Check on ${task.name}`,
        why: "You weren't sure, and that's normal. A quick look is a good start.",
        reason,
      };
    default:
      return {
        title: words.step,
        why:
          s.records[step.key]?.answer === "in_place"
            ? caring
              ? "This is taken care of. A line or two means someone else could find it."
              : "You have this handled. A line or two means someone else could find it."
            : words.why,
        reason,
      };
  }
}

/** Why a step can't be saved yet. Only an owner can do anything about it. */
export const roomNote = (s: PlanSnapshot) =>
  s.owner ? "This plan is full" : "Included with a paid plan";

export interface HomeWords {
  over: string;
  title: string;
  body: string;
  cta: string;
}

export function homeWords(card: HomeCard, s: PlanSnapshot): HomeWords | null {
  switch (card.kind) {
    case "review":
      // The person it's for may have done all of it
      if (isCaring(s))
        return {
          over: `${atStart(s.name)}'s plan so far`,
          title: "A good start is already here",
          body: "See what's saved before we ask anything.",
          cta: "Take a look",
        };
      return {
        over: "Welcome back",
        title: "You've already done more than you think",
        body: "See what's saved before we ask anything.",
        cta: "Take a look",
      };
    case "begin": {
      const n = card.deck.keys.length;
      return {
        over: "A place to begin",
        title: isCaring(s)
          ? `Find where to start for ${s.name}`
          : "Find your starting point",
        body: `${NUMBER[n] ?? n} quick question${n === 1 ? "" : "s"}, about a minute. There's nothing to fill in.`,
        cta: "Let's begin",
      };
    }
    case "resume":
      return {
        over: card.mine ? "Pick up where you left off" : "Already started",
        title: `${card.deck.title}: ${card.left} card${card.left === 1 ? "" : "s"} to go`,
        body: card.mine
          ? "Your answers are saved."
          : "Someone on this plan answered the others.",
        cta: "Keep going",
      };
    case "finish": {
      const w = stepWords(card.step, s);
      return {
        over: "Pick up where you left off",
        title: w.title,
        body: w.why,
        cta: "Finish",
      };
    }
    case "step": {
      const w = stepWords(card.step, s);
      return { over: w.reason, title: w.title, body: w.why, cta: "Start" };
    }
    case "check_in": {
      const n = card.keys.length;
      return {
        over: "A quick check-in",
        title: isCaring(s)
          ? `Is this still right for ${s.name}?`
          : "Is this still right?",
        body:
          n === 1
            ? "It's been a while since anyone looked at one section. Take a glance."
            : `It's been a while since anyone looked at ${lower(n)} sections. Take a glance.`,
        cta: "Take a look",
      };
    }
    case "next_deck": {
      const n = card.deck.keys.length;
      return {
        over: "Ready for a few more?",
        title: `Next: ${card.deck.title}`,
        body: `${NUMBER[n] ?? n} quick question${n === 1 ? "" : "s"}${card.deck.sensitive ? ", at your own pace." : ", about a minute."}`,
        cta: "Swipe",
      };
    }
    case "waiting":
      return {
        over: "That's enough for now",
        title: "Nothing needs you today",
        body:
          card.count === 1
            ? "You put one thing off. We'll bring it back in a week or two."
            : `You put ${lower(card.count)} things off. We'll bring them back in a week or two.`,
        cta: "",
      };
    case "done":
      return {
        over: "Everything has a place",
        title: "Nothing needs you right now",
        body: "Come back any time something changes.",
        cta: "",
      };
    default:
      return null; // loading, view only, at rest, and backup have their own screens
  }
}

const STEP_LABEL: Record<StepState, string> = {
  done: "Done",
  set_aside: "Set aside",
  invited: "Invited",
  asking: "Looking",
  started: "Started",
  open: "Later",
};

export const stepLabel = (state: StepState, s: PlanSnapshot) =>
  state === "asking" && isCaring(s) ? "Asking" : STEP_LABEL[state];
