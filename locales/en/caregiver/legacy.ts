/**
 * Caregiver Perspective - Legacy Messages Translations (en)
 *
 * Text content for the Legacy Messages pillar for someone filling in a plan
 * on another person's behalf. The messages belong to the person the plan is
 * about; the caregiver helps record them.
 *
 * - "You" is the caregiver (the app user).
 * - `{name}` is what the caregiver calls the person the plan is about.
 * - `{name's}` is the possessive of that name.
 */

import type { Translations } from "../../types";

export const caregiverLegacy: Translations["legacy"] = {
  people: {
    title: "Messages to People",
    description: "Help {name} record personal messages for loved ones",
    tasks: {
      people: {
        title: "Messages to People",
        description: "Video or written messages for specific loved ones",
        triggerText: "Who should hear from {name}?",
        guidanceHeading:
          "Who would {name} like to leave a personal message for?",
        guidance:
          "These messages are a gift from {name}. A few honest words can bring more comfort than you might imagine. There’s no script — your part is simply helping to record them.",
        tips: [
          "Ask {name} who matters most — a spouse, a child, a close friend, a sibling.",
          "Not everything needs to be said. Even a short message can mean the world.",
          "It’s okay to record multiple takes. Only the final version is saved.",
        ],
        pacingNote: "You can always come back to add more messages later.",
      },
    },
  },
  story: {
    title: "{name's} Story",
    description: "Who {name} is — in their own words",
    tasks: {
      story: {
        title: "{name's} Story",
        description: "A video or written reflection on {name's} life",
        triggerText: "What would {name} want people to remember?",
        guidanceHeading:
          "If the people {name} loves could hear this story, what should they know?",
        guidance:
          "This isn’t a biography — it’s a chance for {name} to share what matters. The moments that shaped a life, the things worth being proud of, the lessons to pass on.",
        tips: [
          "Start by asking about a single memory that feels important.",
          "Childhood, career, relationships — or none of those. Let {name} choose.",
          "Don’t tidy up the wording. A real voice is what makes this meaningful.",
          "Consider asking what values have guided {name}, and what has brought the most joy.",
        ],
        pacingNote:
          "This is a big one. Take your time — you can always come back and add more.",
      },
    },
  },
  future: {
    title: "Future Moments",
    description: "Messages for milestones {name} may not be there for",
    tasks: {
      future: {
        title: "Future Moments",
        description: "Messages for graduations, weddings, birthdays, and more",
        triggerText: "What future moments matter to {name}?",
        guidanceHeading:
          "Is there a future moment {name} would want to be part of?",
        guidance:
          "Some of life’s biggest moments haven’t happened yet. A graduation, a wedding, a milestone birthday. {name} can leave the words now, ready for someone {name} trusts to share on the day.",
        tips: [
          "Think about upcoming milestones for children, grandchildren, or loved ones.",
          "No one needs to predict the future — just record what {name} would want to say on the day.",
          "A wedding toast, words of encouragement before a big move, or simply “I’m proud of you.”",
        ],
        pacingNote:
          "You can add messages for as many future moments as {name} would like.",
      },
    },
  },
};
