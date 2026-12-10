/**
 * Caregiver Perspective - Wishes Translations (en)
 *
 * Text content for the Wishes & Guidance for someone filling in a plan on
 * another person's behalf. The wishes belong to the person the plan is about;
 * the caregiver records them.
 *
 * - "You" is the caregiver (the app user).
 * - `{name}` is what the caregiver calls the person the plan is about.
 * - `{name's}` is the possessive of that name.
 */

import type { Translations } from "../../types";

export const caregiverWishes: Translations["wishes"] = {
  carePrefs: {
    title: "Care Preferences",
    description: "What matters when health decisions are being made",
    tasks: {
      whatMatters: {
        title: "What Matters Most",
        description: "{name's} priorities for care",
        triggerText: "Take your time with this",
        guidanceHeading:
          "When it comes to medical care, what matters most to {name}?",
        guidance:
          "There's no right answer here. This is about understanding what a meaningful life looks like to {name}, in their own words.",
        tips: [
          "Ask what makes a day feel worth living — connection? Comfort? Being present?",
          "Some people prioritize length of life, others prioritize quality. Both are valid.",
          "Write down what {name} says, even if you'd choose differently. This is their answer to give.",
        ],
        pacingNote: "These are big questions. It's okay to come back later.",
      },
      qualityOfLife: {
        title: "Quality of Life",
        description: "When to shift focus",
        triggerText:
          "Are there circumstances where {name} would want to let nature take its course?",
        guidanceHeading:
          "Are there circumstances where {name} would want to let nature take its course?",
        guidance:
          "This isn't about giving up — it's about giving the people close to {name} clarity during an impossible time.",
        tips: [
          "Without guidance, families often feel guilty no matter what they decide. {name's} words can lift that weight.",
          "No one is making a medical decision right now. These are values that can help guide decisions later.",
          "Uncertainty is okay. Even partial guidance helps more than silence.",
        ],
      },
      comfortVsTreatment: {
        title: "Comfort vs Treatment",
        description: "Pain, alertness, dignity",
        triggerText: "How should comfort and treatment be balanced?",
        guidanceHeading: "How should comfort and treatment be balanced?",
        guidance:
          "There's no wrong answer. Some people want every possible treatment; others prioritize peace and comfort. What matters is that the family knows what {name} would want.",
        tips: [
          "Ask what matters more: more time or better quality time?",
          "Pain medication can cause drowsiness — how much does staying alert matter to {name}?",
          "It's okay for the answer to be 'I trust my care team to decide.' That's a valid preference.",
        ],
      },
      advanceDirective: {
        title: "Advance Directive",
        description: "Formal documents on file",
        triggerText: "Does {name} have advance directive documents?",
        guidanceHeading:
          "Legal documents give the people {name} trusts the authority to act.",
        guidance:
          "An advance directive or healthcare proxy ensures {name's} wishes are followed — and that someone {name} trusts can make decisions if needed.",
        tips: [
          "A healthcare proxy names someone to make medical decisions on a person's behalf.",
          "A living will states what treatments a person does or doesn't want.",
          "Even without documents yet, noting who {name} would want deciding helps.",
        ],
      },
    },
  },

  endOfLife: {
    title: "End-of-Life & After-Death",
    description: "What should happen when life is ending or has ended",
    tasks: {
      setting: {
        title: "End-of-Life Setting",
        description: "Home, hospital, hospice",
        triggerText: "Where would {name} want to be, given the choice?",
        guidanceHeading: "Where would {name} want to be, given the choice?",
        guidance:
          "Home, hospice, hospital — each has trade-offs. Knowing {name's} preference helps the family honor it when decisions need to be made quickly.",
        tips: [
          "Home care is possible for many situations, but requires family support.",
          "Hospice facilities specialize in comfort care and often allow more visitors.",
          "It's okay to say 'wherever makes sense at the time' — flexibility is valid.",
        ],
      },
      afterDeath: {
        title: "After-Death Preferences",
        description: "Burial, cremation, other",
        triggerText: "Having this written down is a gift to {name's} family.",
        guidanceHeading:
          "Having this written down is a gift to {name's} family.",
        guidance:
          "Burial, cremation, green burial — whatever {name} chooses, stating it removes a heavy decision during an already difficult time.",
        tips: [
          "Strong preferences, stated clearly, remove guilt from the decision.",
          "If {name} is flexible, saying so is equally valuable. 'Whatever brings comfort' is valid.",
          "Pre-arrangements can save the family money and stress, but aren't required.",
        ],
      },
      service: {
        title: "Service or Remembrance",
        description: "Ceremony and memorial wishes",
        triggerText: "How would {name} want to be remembered?",
        guidanceHeading: "How would {name} want to be remembered?",
        guidance:
          "A quiet gathering, a big celebration, or nothing at all — the family will feel more at peace knowing what {name} would want.",
        tips: [
          "Think about gatherings {name} has attended — what felt right, and what didn't?",
          "Some people want celebration; others prefer quiet. Both are meaningful.",
          "If a song or reading matters, write it down — others may not know.",
          "Even 'keep it simple' or 'make it a party' gives helpful direction.",
        ],
      },
      organDonation: {
        title: "Organ Donation",
        description: "{name's} wishes on donation",
        triggerText: "One decision could save several lives.",
        guidanceHeading: "One decision could save several lives.",
        guidance:
          "Organ donation happens quickly after death, so the family needs to know {name's} wishes in advance. Stating them clearly removes doubt during an already difficult time.",
        tips: [
          "The choice can be to donate everything, specific organs only, or nothing at all.",
          "Being on the registry helps, but the family still needs to know what {name} wants.",
          "Religious and cultural considerations are respected — note any concerns here.",
        ],
      },
    },
  },

  values: {
    title: "Personal Values & Guidance",
    description:
      "Emotional and relational guidance for those closest to {name}",
    tasks: {
      lovedOnesKnow: {
        title: "What Loved Ones Should Know",
        description: "Final words and reminders",
        triggerText: "What would {name} want the people they love to know?",
        guidanceHeading: "What would {name} want the people they love to know?",
        guidance:
          "These words are a gift — to {name} for saying them, and to the people who will receive them.",
        tips: [
          "Write {name's} words as they're spoken. Their voice matters more than polish.",
          "Gratitude is powerful. Naming specific moments means more than general praise.",
          "If there are apologies or regrets, this is a chance to release them.",
          "Not everything needs filling in. Even one honest paragraph is valuable.",
        ],
      },
      faith: {
        title: "Faith & Spiritual Preferences",
        description: "Beliefs and traditions",
        triggerText: "What traditions or beliefs should be honored?",
        guidanceHeading: "What traditions or beliefs should be honored?",
        guidance:
          "Whether deeply religious, casually spiritual, or secular — the family will want to respect what matters to {name}.",
        tips: [
          "Include any rituals, prayers, or customs that should be observed.",
          "If {name} has a religious leader or congregation, note their contact info.",
          "Even 'no religious service' is helpful guidance.",
        ],
      },
      hardSituations: {
        title: "Hard Situations",
        description: "Guidance for conflict",
        triggerText: "Need help getting started?",
        guidanceHeading:
          "{name's} words can prevent conflict during an already difficult time.",
        guidance:
          "Grief makes people reactive. When {name} names who should decide, how to handle disagreements, and what matters most — the family has a way forward.",
        tips: [
          "Record who {name} wants as primary decision-maker and why, even if that's you.",
          "Acknowledge that people might disagree — and note guidance for resolving it.",
          "What matters more than getting things 'right'? Family harmony? Honoring {name's} memory?",
        ],
        pacingNote:
          "This can bring up strong emotions. It's okay to take breaks.",
      },
    },
  },
};
