/**
 * Owner Perspective - Common UI Translations (en)
 *
 * Common UI strings (buttons, empty states, progress text) from the owner's perspective.
 */

import type { Translations } from "../../types";

export const ownerCommon: Translations["common"] = {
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
      description: "Add the first person your loved ones should reach out to.",
    },
    contactsBackup: {
      title: "No contacts added yet",
      description: "Additional people your loved ones should reach out to.",
    },
    people: {
      title: "No people added yet",
      description: "Who else plays an important role in your life?",
    },
    financial: {
      title: "No accounts added yet",
      description:
        "Add your first financial account so your loved ones know where everything is.",
    },
    insurance: {
      title: "No policies added yet",
      description:
        "Add your insurance policies so your loved ones know what coverage exists.",
    },
    documents: {
      title: "No documents added yet",
      description:
        "Add your important legal documents so others know where to find them.",
    },
    property: {
      title: "Nothing added yet",
      description: "Add your property, vehicles, and other physical assets.",
    },
    pets: {
      title: "No pets added yet",
      description: "Add your pets so others know how to care for them.",
    },
    digital: {
      title: "No accounts added yet",
      description:
        "Add your important digital accounts and how to access them.",
    },
    digitalEmail: {
      title: "No email accounts added yet",
      description:
        "Add your email accounts so others can access important communications.",
    },
    digitalPasswords: {
      title: "No password info added yet",
      description:
        "Note where your passwords are stored and how to access them.",
    },
    digitalDevices: {
      title: "No devices added yet",
      description:
        "Add your phones, computers, and tablets with access information.",
    },
    digitalSocial: {
      title: "No social accounts added yet",
      description:
        "Add your social media accounts and any legacy settings you've configured.",
    },
    messages: {
      title: "No messages yet",
      description:
        "Who deserves to hear your voice? Leave a personal message for someone you love.",
      button: "Create Your First Message",
    },
    futureMoments: {
      title: "No future moments yet",
      description:
        "Think of the milestones you want to be part of — graduations, weddings, birthdays — and leave a message for that day.",
      button: "Add Your First Moment",
    },
  },

  progress: {
    notStarted: "Not started",
    itemsAdded: (count: number) =>
      `${count} ${count === 1 ? "item" : "items"} added`,
    completed: "Completed",
  },

  notApplicable: {
    button: "Doesn't apply to me",
    changeMyMind: "Undo",
    title: "You've marked this as not applicable",
    description: "If things change, you can always come back.",
    marked: "Marked as not applicable",
  },
};
