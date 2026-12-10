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
        "Add the people {name} would want called first in an emergency.",
    },
    people: {
      title: "No people added yet",
      description:
        "Add the other people in {name's} life who matter and should be in the loop.",
    },
    financial: {
      title: "No accounts added yet",
      description:
        "Add {name's} bank accounts, investments, and other financial accounts.",
    },
    insurance: {
      title: "No policies added yet",
      description:
        "Add {name's} insurance policies so everyone knows what coverage exists.",
    },
    documents: {
      title: "No documents added yet",
      description: "Add important documents and note where {name} keeps them.",
    },
    property: {
      title: "No property added yet",
      description:
        "Add {name's} real estate, vehicles, and other physical assets.",
    },
    pets: {
      title: "No pets added yet",
      description:
        "Add {name's} pets and include care instructions for whoever will look after them.",
    },
    digital: {
      title: "No accounts added yet",
      description:
        "Add {name's} digital accounts and explain how to access them.",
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
