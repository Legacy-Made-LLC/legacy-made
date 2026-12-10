/**
 * Caregiver Perspective - Page-Level Translations (en)
 *
 * Text content for tab pages for someone filling in a plan on another
 * person's behalf.
 *
 * - "You" is the caregiver (the app user).
 * - `{name}` is what the caregiver calls the person the plan is about.
 * - `{name's}` is the possessive of that name.
 */

import type { Translations } from "../../types";

export const caregiverPages: Translations["pages"] = {
  home: {
    pageTitle: "{name's} Plan",
    greeting: [
      "One step at a time.",
      "There’s no rush. This is a kind thing to do for {name}.",
      "A little progress today is more than enough.",
      "You’re helping someone you care about.",
      "Every small step makes a difference.",
      "What matters is that you’ve started.",
    ],
    information: "Accounts, documents, and key contacts — all in one place.",
    wishes: "{name's} healthcare values and end-of-life preferences.",
    legacy: "Letters, videos, and memories for the people {name} loves.",
    family: "Share access and keep the family in the loop.",
    pillarActions: {
      information: "Organize accounts and contacts",
      wishes: "Record {name's} wishes and values",
      legacy: "Record messages for loved ones",
      family: "Share access with loved ones",
      comingSoon: "Coming soon",
    },
    quickActions: {
      contacts: "Add a contact",
      people: "Add a person",
      finances: "Add an account",
      insurance: "Add a policy",
      documents: "Add a document",
      property: "Add property",
      pets: "Add a pet",
      digital: "Add digital access",
      carePrefs: "Record care preferences",
      endOfLife: "Record end-of-life wishes",
      values: "Record {name's} values",
      legacyPeople: "Add a message",
      legacyStory: "Record {name's} story",
      legacyFuture: "Record a future moment",
      addTrustedContact: "Share {name's} plan",
    },
    guidance: {
      allComplete: {
        title: "You’ve covered everything",
        body: "{name's} plan is complete. No one in the family will be left guessing.",
        cta: "Review the plan",
      },
      vaultComplete: {
        title: "The information is organized",
        body: "Ready to record {name's} wishes and values?",
        cta: "Explore Wishes",
      },
      wishesComplete: {
        title: "{name's} wishes are recorded",
        body: "Want to make sure the accounts and contacts are organized too?",
        cta: "Explore Information",
      },
      legacyComplete: {
        title: "The messages are ready",
        body: "{name's} words will reach the people who matter, when it matters most. Ready to organize the rest?",
        cta: "Keep going",
      },
      makingProgress: {
        title: "You’re making real progress",
        body: "Every section you complete is one less thing anyone has to figure out later.",
        cta: "Keep going",
      },
      backupKey: {
        title: "Back Up Your Access",
        body: "Set up a recovery method so you can restore access to the plans in your account if you lose your phone or switch devices.",
        cta: "Set Up Recovery",
        secondaryCta: "Not now",
      },
      addTrustedContact: {
        title: "Share this plan with someone {name} trusts",
        body: "Adding a trusted contact means the right person can access the plan when it matters most.",
        cta: "Add Trusted Contact",
        secondaryCta: "Not now",
      },
      continue: {
        title: "Continue where you left off",
        body: "You were working on {sectionTitle}",
        cta: "Continue",
      },
      startedVault: {
        title: "A good start on {name's} information",
        body: "When the time feels right, wishes and values are here too.",
        cta: "Explore Wishes",
      },
      startedWishes: {
        title: "{name's} wishes are taking shape",
        body: "Adding accounts and contacts helps complete the picture.",
        cta: "Explore Information",
      },
      startedLegacy: {
        title: "{name's} messages are taking shape",
        body: "Adding accounts and contacts helps complete the picture.",
        cta: "Explore Information",
      },
      brandNew: {
        title: "A good place to start",
        body: "Most people begin with one of {name's} key contacts or a financial account. There’s no wrong place to start.",
        cta: "Start with contacts",
      },
      sharedPlan: {
        title: "{name's} Progress",
        body: "Here is what’s been organized so far.",
      },
    },
  },
  information: {
    description:
      "Accounts, documents, and contacts —\norganized for when it matters",
  },
  wishes: {
    description: "{name's} values and wishes,\nfor those who matter most",
  },
  legacy: {
    description: "Letters, videos, and memories\nfor the people {name} loves",
  },
  family: {
    title: "Family Access",
    description: "Choose who can access\n{name's} plan — and when.",
    trustedContactsHeader: "TRUSTED CONTACTS",
    sharedWithMeHeader: "SHARED WITH ME",
    emptyTitle: "Share this plan with\nsomeone {name} trusts",
    emptyDescription:
      "Give a family member, friend, or advisor access so they’re never left guessing.",
    emptyButton: "Add Trusted Contact",
    sharedWithMeEmpty:
      "When someone shares their plan with you, it will appear here.",
  },
};
