/** The words on the guided screens, for someone planning for themselves. */

import { TASK } from "./catalog";
import {
  viewTask,
  type HomeCard,
  type NextStep,
  type PlanSnapshot,
} from "./engine";
import type { StepState } from "./path";

const NUMBER = ["No", "One", "Two", "Three"];
const lower = (n: number) => (NUMBER[n] ?? String(n)).toLowerCase();

export interface StepWords {
  title: string;
  why: string;
  reason: string;
}

export function stepWords(step: NextStep, s: PlanSnapshot): StepWords {
  const task = TASK[step.key];
  const reason = step.needsRoom
    ? `${step.reason}. Included with a paid plan`
    : step.reason;
  switch (step.action) {
    case "finish": {
      const missing = viewTask(step.key, s).evidence.missing;
      return {
        title: `Finish ${task.name}`,
        why: missing ? `It just needs ${missing}.` : task.self.why,
        reason,
      };
    }
    case "check":
      return {
        title: `Check on ${task.name}`,
        why: "You weren't sure, and that's normal. A quick look is a good start.",
        reason,
      };
    default:
      return {
        title: task.self.step,
        why:
          s.records[step.key]?.answer === "in_place"
            ? "You have this handled. A line or two means someone else could find it."
            : task.self.why,
        reason,
      };
  }
}

export interface HomeWords {
  over: string;
  title: string;
  body: string;
  cta: string;
}

export function homeWords(card: HomeCard, s: PlanSnapshot): HomeWords | null {
  switch (card.kind) {
    case "review":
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
        title: "Find your starting point",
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

export const STEP_LABEL: Record<StepState, string> = {
  done: "Done",
  set_aside: "Set aside",
  invited: "Invited",
  asking: "Looking",
  started: "Started",
  open: "Later",
};
