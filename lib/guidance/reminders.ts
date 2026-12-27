/** The one question about reminders: when to ask it, and what it says. */

import type { ReminderFrequency, ReminderPreferences } from "@/api/preferences";

export const REMINDER_CHOICES: readonly {
  value: ReminderFrequency;
  label: string;
}[] = [
  { value: "weekly", label: "Once a week" },
  { value: "biweekly", label: "Every two weeks" },
  { value: "monthly", label: "Once a month" },
];

export interface ReminderQuestionInput {
  /** Asked here before, or by the app's own pop-up */
  asked: boolean;
  /** Undefined until the saved settings load */
  saved: ReminderPreferences | undefined;
  /** Undefined until the phone answers */
  permission: "granted" | "denied" | "undetermined" | undefined;
}

/**
 * Ask once, and only someone who hasn't settled it: reminders that already
 * arrive, or were turned off in Settings, are an answer. If anything is
 * unknown, don't ask now. The next stop is soon enough.
 */
export function shouldAskAboutReminders(q: ReminderQuestionInput): boolean {
  if (q.asked || !q.saved || !q.permission) return false;
  return q.saved.enabled && q.permission !== "granted";
}

/** When they'd arrive. The question never changes a time already chosen. */
export function reminderTime(
  saved: Pick<ReminderPreferences, "time_of_day"> | undefined,
): string {
  switch (saved?.time_of_day) {
    case "morning":
      return "Mornings around 8.";
    case "afternoon":
      return "Around noon.";
    case "custom":
      return "At the time you chose in Settings.";
    default:
      return "Evenings around 6.";
  }
}
