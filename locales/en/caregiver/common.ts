/**
 * Caregiver Perspective - Common UI Translations (en)
 *
 * Common UI strings (buttons, empty states, progress text) for someone
 * filling in a plan on another person's behalf.
 *
 * - "You" is the caregiver (the app user).
 * - `{name}` is what the caregiver calls the person the plan is about.
 * - `{name's}` is the possessive of that name.
 */

import type { Translations } from "../../types";

export const caregiverCommon: Translations["common"] = {
  buttons: {
    save: "Save",
    delete: "Delete",
    cancel: "Cancel",
    markComplete: "Mark Complete",
    markIncomplete: "Mark Incomplete",
    comeBackLater: "I'll Come Back Later",
    addContact: "Add Contact",
    addAccount: "Add Account",
    addPolicy: "Add Policy",
    addDocument: "Add Document",
    addProperty: "Add Property",
    addPet: "Add Pet",
    addAccount_digital: "Add Account",
  },

  emptyStates: {
    contacts: {
      title: "No contacts added yet",
      description:
        "Add the first person {name's} loved ones should reach out to.",
    },
    contactsBackup: {
      title: "No contacts added yet",
      description: "Additional people {name's} loved ones should reach out to.",
    },
    people: {
      title: "No people added yet",
      description: "Who else plays an important role in {name's} life?",
    },
    financial: {
      title: "No accounts added yet",
      description:
        "Add {name's} first financial account so their loved ones know where everything is.",
    },
    insurance: {
      title: "No policies added yet",
      description:
        "Add {name's} insurance policies so their loved ones know what coverage exists.",
    },
    documents: {
      title: "No documents added yet",
      description:
        "Add {name's} important legal documents so others know where to find them.",
    },
    property: {
      title: "Nothing added yet",
      description:
        "Add {name's} property, vehicles, and other physical assets.",
    },
    pets: {
      title: "No pets added yet",
      description: "Add {name's} pets so others know how to care for them.",
    },
    digital: {
      title: "No accounts added yet",
      description:
        "Add {name's} important digital accounts and how to access them.",
    },
    digitalEmail: {
      title: "No email accounts added yet",
      description:
        "Add {name's} email accounts so others can access important communications.",
    },
    digitalPasswords: {
      title: "No password info added yet",
      description:
        "Note where {name's} passwords are stored and how to access them.",
    },
    digitalDevices: {
      title: "No devices added yet",
      description:
        "Add {name's} phones, computers, and tablets with access information.",
    },
    digitalSocial: {
      title: "No social accounts added yet",
      description:
        "Add {name's} social media accounts and any legacy settings they've configured.",
    },
    messages: {
      title: "No messages yet",
      description:
        "Who deserves to hear {name's} voice? Help {name} leave a personal message for someone they love.",
      button: "Create the First Message",
    },
    futureMoments: {
      title: "No future moments yet",
      description:
        "Think of the milestones {name} wants to be part of — graduations, weddings, birthdays — and help them leave a message for that day.",
      button: "Add the First Moment",
    },
  },

  progress: {
    notStarted: "Not started",
    itemsAdded: (count: number) =>
      `${count} ${count === 1 ? "item" : "items"} added`,
    completed: "Completed",
  },

  notApplicable: {
    button: "Doesn't apply to {name}",
    changeMyMind: "Undo",
    title: "You've marked this as not applicable",
    description: "If things change, you can always come back.",
    marked: "Marked as not applicable",
  },
};
