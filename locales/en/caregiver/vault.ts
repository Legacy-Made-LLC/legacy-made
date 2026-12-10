/**
 * Caregiver Perspective - Vault Translations (en)
 *
 * Text content for the Information Vault for someone filling in a plan on
 * another person's behalf.
 *
 * - "You" is the caregiver (the app user).
 * - `{name}` is what the caregiver calls the person the plan is about.
 * - `{name's}` is the possessive of that name.
 */

import type { Translations } from "../../types";

export const caregiverVault: Translations["vault"] = {
  contacts: {
    title: "Who to Contact First",
    description: "The people {name} trusts to step in and help coordinate",
    tasks: {
      primary: {
        title: "Primary Contacts",
        description: "The people {name} trusts to step in and help coordinate",
        triggerText: "Who should be contacted first?",
        guidanceHeading: "The primary point of contact.",
        guidance:
          "Choose the person {name} trusts to help coordinate and guide others when it matters most.",
        tips: [
          "Someone who lives nearby or can travel quickly is a good choice.",
          "Make sure they know they're a primary contact — don't surprise them.",
          "Consider both a family member and a close friend. That may include you.",
        ],
      },
      backup: {
        title: "Backup Contacts",
        description: "Attorney, financial advisor, close friends",
        triggerText: "Who else should know right away?",
        guidanceHeading: "Who else should know right away?",
        guidance:
          "These are the other people to contact early — relatives, close friends, or professionals.",
        tips: [
          "Include {name's} attorney, financial advisor, and accountant, if there are any.",
          "Add close friends who should hear the news personally, not secondhand.",
          "Consider including an employer or business partner if relevant.",
        ],
      },
    },
  },

  people: {
    title: "Important People",
    description: "Others who matter and should be in the loop",
    tasks: {
      people: {
        title: "Important People",
        description: "Others who matter and should be in the loop",
        triggerText: "Who else matters in {name's} life?",
        guidanceHeading: "Who else matters in {name's} life?",
        guidance:
          "Beyond the inner circle, there are people who should know — and some the family may not know about yet.",
        tips: [
          "Think about neighbors, coworkers, or community members who matter to {name}.",
          "Include anyone who expects a regular call or visit.",
          "Consider people who might be holding a spare key or some belongings.",
        ],
      },
    },
  },

  finances: {
    title: "Financial Accounts",
    description: "Bank, investment, and retirement accounts",
    tasks: {
      accounts: {
        title: "Financial Accounts",
        description: "Bank, investment, and retirement accounts",
        triggerText: "Wondering what accounts to list?",
        guidanceHeading: "The family just needs to know these accounts exist.",
        guidance:
          "You don't need full account numbers — just enough to contact the right institutions later.",
        tips: [
          "Include checking, savings, and any investment accounts.",
          "Don't forget retirement accounts like 401(k)s and IRAs.",
          "Ask {name} about accounts with automatic deposits or withdrawals.",
          "Include debts too — mortgages, loans, and credit cards.",
        ],
      },
    },
  },

  insurance: {
    title: "Insurance Policies",
    description: "Coverage to know about when it matters most",
    tasks: {
      policies: {
        title: "Insurance Policies",
        description: "Coverage to know about when it matters most",
        triggerText: "What policies should you include?",
        guidanceHeading:
          "Insurance benefits only help if others know they exist.",
        guidance:
          "Many families miss out on coverage they're entitled to simply because they didn't know about it.",
        tips: [
          "Include life, health, home, auto, and any umbrella policies.",
          "Note any policies through {name's} employer, past or present.",
          "Include policy numbers and agent contacts. A recent statement often has both.",
          "Check for accidental death coverage on credit cards or memberships.",
        ],
      },
    },
  },

  documents: {
    title: "Documents",
    description: "Legal papers and important records",
    tasks: {
      legal: {
        title: "Legal Documents",
        description: "Wills, trusts, and powers of attorney",
        triggerText: "Which documents matter most?",
        guidanceHeading:
          "These documents give the people {name} trusts the authority to act.",
        guidance:
          "When the time comes, these will need to be found quickly. Note where {name} keeps each one.",
        tips: [
          "Include the will, trust, and any powers of attorney.",
          "Note both the physical location and any digital copies.",
          "Make sure the executor knows where to find these.",
          "If {name} has an attorney, they may already hold copies.",
        ],
        pacingNote:
          "These can be emotional to talk about. It's okay to take breaks.",
      },
      other: {
        title: "Other Documents",
        description: "Birth certificates, passports, and other records",
        triggerText: "What other records should you note?",
        guidanceHeading: "These are the records others may need.",
        guidance:
          "Record {name's} personal documents like birth certificates, passports, and Social Security cards. Note where originals are stored.",
        tips: [
          "Include birth certificates, marriage certificates, and divorce decrees.",
          "Note where the passport and Social Security card are kept.",
          "Add military records, naturalization papers, or adoption records if relevant.",
        ],
      },
    },
  },

  property: {
    title: "Property & Vehicles",
    description: "Real estate, vehicles, and physical assets",
    tasks: {
      property: {
        title: "Property & Vehicles",
        description: "Real estate, vehicles, and physical assets",
        triggerText: "What property should you include?",
        guidanceHeading:
          "The family won't know what exists unless it's written down.",
        guidance:
          "Properties, vehicles, storage units — if there's a key, a title, or a code, note it here.",
        tips: [
          "Include all real estate, even vacation properties or land.",
          "Ask {name} where titles and deeds are stored.",
          "Don't forget storage units, safe deposit boxes, or rental properties.",
          "Include any vehicles — cars, boats, motorcycles, RVs.",
        ],
      },
    },
  },

  pets: {
    title: "Pets",
    description: "Care instructions for {name's} animal companions",
    tasks: {
      pets: {
        title: "Pets",
        description: "Care instructions for {name's} animal companions",
        triggerText: "How can you plan for {name's} pets?",
        guidanceHeading: "These pets depend on {name} — and on a plan.",
        guidance:
          "Include each pet's care needs, veterinarian information, and who has agreed to care for them. This ensures they're looked after by someone who knows what they need.",
        tips: [
          "Ask in advance whether the person {name} has in mind is willing.",
          "Include feeding schedules, medications, and special needs.",
          "Note the veterinarian's contact information.",
          "Consider including favorite toys, treats, or routines.",
        ],
        pacingNote: "This is a loving thing to do for {name's} companions.",
      },
    },
  },

  digital: {
    title: "Digital Access",
    description: "How to access {name's} online accounts",
    tasks: {
      email: {
        title: "Email",
        description: "Primary email accounts",
        triggerText: "Why is email access so important?",
        guidanceHeading: "Email is often the key to everything else.",
        guidance:
          "List {name's} email accounts, especially the primary one. Email is often the key to recovering other accounts, so this is critical information.",
        tips: [
          "A primary email can reset passwords for most other accounts.",
          "Note any recovery emails or phone numbers set up.",
          "Ask {name} about setting up a legacy contact if the provider offers it.",
        ],
      },
      passwords: {
        title: "Passwords & Access",
        description: "Password managers and access methods",
        triggerText: "How should access info be shared?",
        guidanceHeading:
          "Don't store passwords here — just explain how to find them.",
        guidance:
          "Note where {name} keeps passwords (password manager, written down, etc.) and how to access them. Don't store actual passwords here — just explain how to find them.",
        tips: [
          "If there's a password manager, explain how to access it.",
          "Note if there's a physical backup like an emergency kit.",
          "{name} may want to share access with a trusted person now.",
        ],
      },
      devices: {
        title: "Devices",
        description: "Phones, computers, and tablets",
        triggerText: "What devices should you note?",
        guidanceHeading: "{name's} devices may hold important information.",
        guidance:
          "List each device and how to access it. Include passcodes or where to find them, and any important data stored locally.",
        tips: [
          "Include phones, computers, tablets, and any smart home devices.",
          "With {name's} okay, note passcodes or where to find them securely.",
          "Mention any important files stored only on specific devices.",
        ],
      },
      social: {
        title: "Social Media",
        description: "Social media and online accounts",
        triggerText: "What about {name's} online presence?",
        guidanceHeading: "What should happen to {name's} online presence?",
        guidance:
          "List social media accounts and any memorialization or legacy contact settings already in place. Note any accounts {name} would want deactivated or preserved.",
        tips: [
          "Many platforms offer memorialization or legacy contact options.",
          "Ask which accounts should be preserved and which deleted.",
          "Include subscriptions, streaming services, and online memberships.",
        ],
      },
    },
  },
};
