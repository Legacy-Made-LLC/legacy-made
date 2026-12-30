/**
 * Words to borrow for bringing something up with the person a plan is for.
 * Short and ordinary, and never about death unless the topic is.
 */

import { NO_NAME } from "./person";

/** Finishes "Could we sit down for ten minutes and talk about ..." */
export const TOPIC: Record<string, string> = {
  "contacts.primary": "who you'd want called first",
  "contacts.backup": "who else to call if the first person can't be reached",
  people: "who you'd want us to tell",
  financial: "where your accounts are",
  insurance: "your insurance",
  "documents.legal": "where your important papers are",
  "documents.other": "where things like your birth certificate are",
  property: "your home and who has the keys",
  pets: "who would look after your pets",
  "digital.email": "how someone could reach your email",
  "digital.passwords": "how you keep your passwords",
  "digital.devices": "how to get into your phone if you needed help",
  "digital.social": "what you'd want done with your social accounts",
  "wishes.carePrefs.whatMatters": "what matters most to you",
  "wishes.carePrefs.qualityOfLife": "what makes a good day for you",
  "wishes.carePrefs.comfortVsTreatment":
    "how you'd want to be cared for if you were very ill",
  "wishes.carePrefs.advanceDirective":
    "who you'd want to speak for you if you couldn't",
  "wishes.endOfLife.setting": "where you'd want to be if you needed care",
  "wishes.endOfLife.afterDeath": "what you'd want after you're gone",
  "wishes.endOfLife.service": "how you'd want to be remembered",
  "wishes.endOfLife.organDonation": "how you feel about organ donation",
  "wishes.values.lovedOnesKnow": "what you'd want everyone to know",
  "wishes.values.faith": "the traditions that matter to you",
  "wishes.values.hardSituations":
    "who should decide if the family doesn't agree",
  "messages.people": "leaving a message for someone you love",
  "messages.story": "a story from your life",
  "messages.future": "a message for a day still to come",
};

export function askWords(key: string, name: string): string {
  const topic = TOPIC[key] ?? "a few things that would help the family";
  const opening = key.startsWith("messages.")
    ? "I'd love to save some of this for the family."
    : "I'd like to be able to help if you ever need it.";
  const hello = name === NO_NAME ? "" : `${name}, `;
  return `${hello}${opening} Could we sit down for ten minutes and talk about ${topic}?`;
}
