/**
 * Onboarding wording
 *
 * The text of each onboarding screen that changes with the path chosen on
 * "What brought you here?".
 *
 * - Every string is written twice, once for someone planning for themselves
 *   ("you") and once for someone helping another person. A "you" string is
 *   never reused with a pronoun swapped in.
 * - The second version names the person by first name ("Linda’s plan"). Only
 *   when no name was entered does it fall back to "them" / "their".
 *
 * Free of React so it can be unit tested.
 */

import type { PlanningFor } from "@/data/OnboardingContext";
import { possessive } from "@/lib/planDisplay";

import type { ContactRole } from "./onboardingPath";

// ============================================================================
// Who the wording is about
// ============================================================================

/** How the person being helped is named inside a sentence. */
export interface SubjectWords {
  /** "Linda", or "them" when no name was entered */
  name: string;
  /** "Linda’s", or "their" */
  possessive: string;
  /** The possessive at the start of a sentence: "Linda’s", or "Their" */
  possessiveStart: string;
}

/** Used when the caregiver path has no name (shouldn't happen). */
const UNNAMED_SUBJECT: SubjectWords = {
  name: "them",
  possessive: "their",
  possessiveStart: "Their",
};

/**
 * The words for the person being helped.
 * @param firstName what was typed on "About them"; blank gives they/them
 */
export function getSubjectWords(firstName: string): SubjectWords {
  const name = firstName.trim();
  if (!name) return UNNAMED_SUBJECT;
  return {
    name,
    possessive: possessive(name),
    possessiveStart: possessive(name),
  };
}

/** Who a screen's wording is written for. */
export type OnboardingAudience =
  | { planningFor: "self" }
  | { planningFor: "other"; subject: SubjectWords }
  | { planningFor: "invited" };

/**
 * The audience for the chosen path.
 * @param planningFor the chosen path; null (not chosen yet) reads as "self"
 * @param subjectFirstName the first name typed on "About them"
 */
export function getOnboardingAudience(
  planningFor: PlanningFor | null,
  subjectFirstName: string,
): OnboardingAudience {
  switch (planningFor) {
    case "other":
      return {
        planningFor: "other",
        subject: getSubjectWords(subjectFirstName),
      };
    case "invited":
      return { planningFor: "invited" };
    default:
      return { planningFor: "self" };
  }
}

// ============================================================================
// Screens 1, 2 and 2b: the same for everyone
// ============================================================================

/** Screen 1: the stanzas that fade in one after another. */
export const INTRO_MESSAGES = [
  "When something happens, will the right people know what to do next?",
  "Most of us mean to get organized, but life gets busy.",
  "Legacy Made guides you through what matters, keeps it private, and makes sure the right person can find it when it counts.",
];

export const INTRO_COPY = {
  button: "Get started",
  buttonHelper: "Takes about a minute",
  trustLine: "Private by design. Encrypted on your device.",
};

/** Screen 2: "What brought you here?" */
export const WHO_FOR_COPY = {
  heading: "What brought you here?",
  encouragement: "Starting is the hardest part, and you’re here.",
  selfCard: {
    title: "I’m planning for myself",
    description: "I want my plan in place.",
  },
  otherCard: {
    title: "I’m helping someone else",
    description: "Family, a friend, or someone in your care.",
  },
  addMoreLater: "You can add more people later.",
  invitationLink: "Have an invitation?",
};

/** Screen 2b: "About them" (caregivers only). */
export const ABOUT_THEM_COPY = {
  heading: "Who are you helping?",
  encouragement: "Taking this on is a real act of care.",
  firstNameLabel: "First name",
  firstNamePlaceholder: "Their first name",
  firstNameHelper: "We’ll use their name throughout so this feels personal.",
  relationshipLabel: "Relationship",
  button: "Continue",
};

// ============================================================================
// Screen 3: scattered
// ============================================================================

export interface ScatteredCopy {
  heading: string;
  body: string;
  encouragement: string;
  button: string;
}

export function getScatteredCopy(audience: OnboardingAudience): ScatteredCopy {
  const shared = {
    encouragement: "You’re not behind. Almost no one has this sorted.",
    button: "Let’s fix this",
  };

  if (audience.planningFor === "other") {
    const { subject } = audience;
    return {
      ...shared,
      heading: "When it matters, you’d be the one searching.",
      body: `${subject.possessiveStart} accounts, policies and wishes are spread across drawers, inboxes and memory, and it’s hard to know what’s missing.`,
    };
  }

  return {
    ...shared,
    heading: "Someone would be left searching.",
    body: "Accounts, policies, passwords and wishes live in drawers, inboxes and your memory. Even a single folder only helps if someone knows what belongs in it and can get to it when it counts.",
  };
}

// ============================================================================
// Screen 4: pillars
// ============================================================================

/**
 * The fourth tile. It used to be "Family"; an account can now hold plans for
 * several people, each shared with its own trusted contacts.
 */
export const PLANS_PILLAR_COPY = {
  title: "Plans",
  description: "Share each plan with people you trust",
};

// ============================================================================
// Screen 5: security
// ============================================================================

export interface SecurityCopy {
  heading: string;
  privateByDesign: { title: string; description: string };
  whoCanSee: { title: string; description: string };
  safeToShare: { title: string; description: string };
  /** Closing line; null leaves it out */
  ownership: string | null;
}

export function getSecurityCopy(audience: OnboardingAudience): SecurityCopy {
  if (audience.planningFor === "other") {
    const { subject } = audience;
    return {
      heading: `${subject.possessiveStart} information stays private.`,
      privateByDesign: {
        title: "Private by design",
        description: `${subject.possessiveStart} information is secured on your device before it ever leaves your phone. Not even Legacy Made can read or access it.`,
      },
      whoCanSee: {
        title: "You control who can see it",
        description: `${subject.possessiveStart} information is only accessible from devices you allow.`,
      },
      safeToShare: {
        title: "Safe to share when you’re ready",
        description: `When you share with family, ${subject.possessive} information stays protected. Only the people you choose can see it.`,
      },
      // "Belongs to you" isn't true of someone else's information.
      ownership: null,
    };
  }

  return {
    heading: "Your information stays private.",
    privateByDesign: {
      title: "Private by design",
      description:
        "Your information is secured on your device before it ever leaves your phone. Not even Legacy Made can read or access it.",
    },
    whoCanSee: {
      title: "You decide who can access it",
      description:
        "Your information is only accessible from devices you allow.",
    },
    safeToShare: {
      title: "Safe to share when you’re ready",
      description:
        "When you share with family, your information stays protected. Only the people you choose can see it.",
    },
    ownership: "Your information belongs to you — always.",
  };
}

// ============================================================================
// Screen 6: who takes the lead
// ============================================================================

export interface ContactIntroCopy {
  heading: string;
  body: string;
  encouragement: string;
  trustLine: string;
  skip: string;
}

/** The two answers a caregiver chooses between on screen 6. */
export const LEAD_CHOICE_COPY = {
  me: "That’s me",
  someoneElse: "Someone else",
};

/** The one button someone planning for themselves sees on screen 6. */
export const CONTACT_INTRO_SELF_BUTTON = "Let’s do this";

export function getContactIntroCopy(
  audience: OnboardingAudience,
): ContactIntroCopy {
  const shared = {
    encouragement: "Just being here is a big step.",
    skip: "I’ll do this later",
  };

  if (audience.planningFor === "other") {
    return {
      ...shared,
      heading: `One important step: who takes the lead for ${audience.subject.name}?`,
      body: "If something unexpected happens, someone needs to coordinate.",
      trustLine: "Nothing is shared with anyone until you decide.",
    };
  }

  return {
    ...shared,
    heading: "One important step: who should take the lead?",
    body: "If something unexpected happens, someone needs to coordinate. Name that person now.",
    trustLine: "Nothing is shared with them until you decide.",
  };
}

// ============================================================================
// Screen 7: first contact
// ============================================================================

export interface ContactFormCopy {
  title: string;
  subtitle: string;
  laterHint: string;
  relationshipLabel: string;
  /** Line under the fields; null leaves it out */
  helper: string | null;
  trustLine: string;
  button: string;
  skip: string;
}

/**
 * @param audience who the plan is for
 * @param contactRole "backup" when a caregiver said they take the lead
 *   themselves and is naming who steps in if they can't
 */
export function getContactFormCopy(
  audience: OnboardingAudience,
  contactRole: ContactRole,
): ContactFormCopy {
  const shared = {
    laterHint: "You can add their contact details later.",
    trustLine: "We won’t contact them without your say-so.",
    button: "Continue",
    skip: "I’ll do this later",
  };
  const leadCopy = {
    title: "Who should be called first?",
    subtitle:
      "The primary point of contact. Someone you trust to help coordinate and guide others when it matters most.",
    helper: "They’ll be the first to know where to turn.",
  };

  if (audience.planningFor !== "other") {
    return { ...shared, ...leadCopy, relationshipLabel: "Relationship" };
  }

  // In someone else's plan, the relationship is the contact's relationship
  // to that person, the same as for every other contact in the plan.
  const relationshipLabel = `Relationship to ${audience.subject.name}`;

  if (contactRole === "backup") {
    return {
      ...shared,
      title: "Who should step in if you can’t?",
      subtitle: `Name a backup for ${audience.subject.name}. Someone you trust to coordinate if you aren’t able to.`,
      relationshipLabel,
      helper: null,
    };
  }

  return { ...shared, ...leadCopy, relationshipLabel };
}

// ============================================================================
// Screen 8: payoff
// ============================================================================

export interface SuccessCopy {
  heading: string;
  encouragement: string;
  trustLine: string;
  button: string;
}

/**
 * @param audience who the plan is for
 * @param contactFirstName first name of the person just named on screen 7;
 *   blank falls back to wording without a name
 */
export function getSuccessCopy(
  audience: OnboardingAudience,
  contactFirstName: string,
): SuccessCopy {
  const contactName = contactFirstName.trim();
  const shared = {
    encouragement: "That’s more than most people ever do.",
    trustLine: contactName
      ? `${contactName} can’t see anything yet. You choose what to share, and when.`
      : "No one can see anything yet. You choose what to share, and when.",
    button: "Continue",
  };

  if (audience.planningFor === "other") {
    return {
      ...shared,
      heading: `You’ve started ${audience.subject.possessive} plan.`,
    };
  }

  return {
    ...shared,
    heading: contactName
      ? `${contactName} will know where to turn.`
      : "You’ve taken the first step.",
  };
}

// ============================================================================
// Screen 9: account creation
// ============================================================================

export interface AccountCreationCopy {
  encouragement: string;
  title: string;
  subtitle: string;
  trustLine: string;
}

export function getAccountCreationCopy(
  audience: OnboardingAudience,
): AccountCreationCopy {
  const shared = {
    encouragement: "Almost done.",
    trustLine: "We never sell your information.",
  };

  switch (audience.planningFor) {
    case "other":
      return {
        ...shared,
        title: "Now, a little about you",
        subtitle: `You’ll manage ${audience.subject.possessive} plan from your account.`,
      };
    case "invited":
      return {
        ...shared,
        title: "Create your account",
        subtitle:
          "Use the email address your invitation was sent to. Your invitation will be waiting once you’re in.",
      };
    case "self":
      return {
        ...shared,
        title: "Tell us about you",
        subtitle:
          "This helps us personalize your experience and keep your information secure.",
      };
  }
}
