/**
 * Every plannable component of Legacy Made, as the guided system sees it.
 *
 * - Keys match the app's existing task keys (vault, wishes, legacy structure
 *   files). "family.access" is the one addition: it mirrors trusted contacts.
 * - `self` copy speaks to the person planning. `care` copy speaks to someone
 *   helping them; {n} is that person's name. Two written versions, so no
 *   pronoun is ever swapped automatically.
 */

export type Pillar = "important_info" | "wishes" | "messages" | "family_access";
export type QuotaKey =
  "entries" | "wishes" | "legacy_messages" | "trusted_contacts";

/** When someone would reach for this. Drives the order of suggestions. */
export type Need = "emergency" | "hours" | "days" | "weeks" | "lasting";

export type DeckId =
  | "first"
  | "access"
  | "home"
  | "people"
  | "papers"
  | "care"
  | "final"
  | "farewell"
  | "heart"
  | "words";

export interface Voice {
  /** The question on the card */
  q: string;
  hint: string;
  /** The action, as a next step */
  step: string;
  why: string;
}

export interface CatalogTask {
  key: string;
  /** The section's own title in the app (locales/en/owner) */
  name: string;
  pillar: Pillar;
  quota: QuotaKey;
  need: Need;
  deck: DeckId;
  /** Contacts can't be set aside in the app today */
  skippable: boolean;
  minutes: number;
  /** Finishes "The people you trust would now know..." */
  helps: string;
  self: Voice;
  care: Voice;
}

/** Small on purpose: a couple of minutes, then one real step. */
export const MAX_CARDS = 3;

/**
 * `after`: how many helpful things should be in place before a set is offered.
 * Wills and "what matters most" wait for one win; the hardest topics for five.
 */
export const DECKS: Record<
  DeckId,
  { title: string; sensitive: boolean; after: number }
> = {
  first: { title: "The essentials", sensitive: false, after: 0 },
  access: { title: "Getting in", sensitive: false, after: 0 },
  home: { title: "Home and pets", sensitive: false, after: 0 },
  people: { title: "People to know", sensitive: false, after: 0 },
  papers: { title: "Papers and priorities", sensitive: false, after: 1 },
  care: { title: "Care wishes", sensitive: true, after: 5 },
  final: { title: "Final wishes", sensitive: true, after: 5 },
  farewell: { title: "Saying goodbye", sensitive: true, after: 5 },
  heart: { title: "For your people", sensitive: true, after: 5 },
  words: { title: "In your words", sensitive: true, after: 5 },
};

export const DECK_ORDER: DeckId[] = [
  "first",
  "access",
  "home",
  "people",
  "papers",
  "care",
  "final",
  "farewell",
  "heart",
  "words",
];

const v = (q: string, hint: string, step: string, why: string): Voice => ({
  q,
  hint,
  step,
  why,
});

type Row = Omit<CatalogTask, "quota" | "skippable" | "pillar"> & {
  skippable?: boolean;
};

const info = (r: Row): CatalogTask => ({
  skippable: true,
  ...r,
  pillar: "important_info",
  quota: "entries",
});
const wish = (r: Row): CatalogTask => ({
  skippable: true,
  ...r,
  pillar: "wishes",
  quota: "wishes",
});
const msg = (r: Row): CatalogTask => ({
  skippable: true,
  ...r,
  pillar: "messages",
  quota: "legacy_messages",
});

export const CATALOG: CatalogTask[] = [
  info({
    key: "contacts.primary",
    name: "Primary Contacts",
    need: "hours",
    deck: "first",
    minutes: 2,
    skippable: false,
    helps: "who to call first",
    self: v(
      "Is there someone who would step in first?",
      "Often a partner, an adult child or a close friend.",
      "Choose who to call first",
      "One name and a phone number gives everyone a place to begin.",
    ),
    care: v(
      "Is there someone who would step in first for {n}?",
      "It might be you.",
      "Choose who to call first for {n}",
      "One name and a phone number gives everyone a place to begin.",
    ),
  }),
  info({
    key: "financial",
    name: "Financial Accounts",
    need: "weeks",
    deck: "first",
    minutes: 2,
    helps: "where to find the main accounts",
    self: v(
      "Could someone find your main accounts?",
      "Just knowing where they are counts.",
      "Add one account",
      "The bank name is enough for today.",
    ),
    care: v(
      "Could someone find {n}'s main accounts?",
      "Just knowing where they are counts.",
      "Add one of {n}'s accounts",
      "The bank name is enough for today.",
    ),
  }),
  info({
    key: "digital.email",
    name: "Email",
    need: "days",
    deck: "access",
    minutes: 1,
    helps: "how to reach the main email",
    self: v(
      "Would someone know how to reach your email?",
      "Email often opens the door to everything else.",
      "Note your main email",
      "The address and how to get in. Never the password itself.",
    ),
    care: v(
      "Would someone know how to reach {n}'s email?",
      "Email often opens the door to everything else.",
      "Note {n}'s main email",
      "The address and how to get in. Never the password itself.",
    ),
  }),
  info({
    key: "insurance",
    name: "Insurance Policies",
    need: "weeks",
    deck: "first",
    minutes: 3,
    helps: "what insurance to look for",
    self: v(
      "Does anyone know what insurance you have?",
      "Life, health, home, auto or through work.",
      "Add one policy",
      "The company and a policy number or agent is plenty.",
    ),
    care: v(
      "Could someone find {n}'s insurance?",
      "Life, health, home, auto or through work.",
      "Add one of {n}'s policies",
      "The company and a policy number or agent is plenty.",
    ),
  }),
  info({
    key: "pets",
    name: "Pets",
    need: "hours",
    deck: "home",
    minutes: 2,
    helps: "who will care for the pets",
    self: v(
      "Is there a plan for your pets?",
      "Who would take them, and what they need.",
      "Name a caretaker",
      "One name gives your pets somewhere to go.",
    ),
    care: v(
      "Is there a plan for {n}'s pets?",
      "Who would take them, and what they need.",
      "Name a caretaker for {n}'s pets",
      "One name gives them somewhere to go.",
    ),
  }),
  wish({
    key: "wishes.carePrefs.whatMatters",
    name: "What Matters Most",
    need: "emergency",
    deck: "papers",
    minutes: 2,
    helps: "what matters most",
    self: v(
      "Does someone know what matters most to you?",
      "The things that make a good day good.",
      "Share what matters most",
      "Pick a few values. They guide every harder decision.",
    ),
    care: v(
      "Have you talked with {n} about what matters most?",
      "The things that make a good day good.",
      "Ask {n} what matters most",
      "A few values guide every harder decision.",
    ),
  }),
  info({
    key: "documents.legal",
    name: "Legal Documents",
    need: "days",
    deck: "papers",
    minutes: 3,
    helps: "where the legal documents are",
    self: v(
      "Do you have a will or other legal documents?",
      "Many people don't yet, and that's okay.",
      "Note where one document is",
      "Knowing where to look saves days of searching.",
    ),
    care: v(
      "Does {n} have a will or other legal documents?",
      "Many people don't yet, and that's okay.",
      "Note where one of {n}'s documents is",
      "Knowing where to look saves days of searching.",
    ),
  }),

  info({
    key: "digital.passwords",
    name: "Passwords & Access",
    need: "days",
    deck: "access",
    minutes: 2,
    helps: "how passwords are kept",
    self: v(
      "Would someone know how you keep your passwords?",
      "An app, a notebook, a browser. Not the passwords.",
      "Note how you keep passwords",
      "Say where they're kept, never what they are.",
    ),
    care: v(
      "Would someone know how {n} keeps passwords?",
      "An app, a notebook, a browser. Not the passwords.",
      "Note how {n} keeps passwords",
      "Say where they're kept, never what they are.",
    ),
  }),
  info({
    key: "digital.devices",
    name: "Devices",
    need: "days",
    deck: "access",
    minutes: 2,
    helps: "how to get into the phone or computer",
    self: v(
      "Could someone get into your phone or computer?",
      "Photos, contacts and codes often live there.",
      "Add your main device",
      "A phone alone can unlock most of what's needed.",
    ),
    care: v(
      "Could someone get into {n}'s phone or computer?",
      "Photos, contacts and codes often live there.",
      "Add {n}'s main device",
      "A phone alone can unlock most of what's needed.",
    ),
  }),
  info({
    key: "digital.social",
    name: "Social Media",
    need: "weeks",
    deck: "people",
    minutes: 2,
    helps: "what to do with social accounts",
    self: v(
      "Does someone know what to do with your social accounts?",
      "Keep, memorialize or close.",
      "Add one social account",
      "Your choice spares someone from guessing.",
    ),
    care: v(
      "Does someone know what {n} wants done with social accounts?",
      "Keep, memorialize or close.",
      "Add one of {n}'s social accounts",
      "A clear choice spares someone from guessing.",
    ),
  }),
  {
    key: "family.access",
    name: "Shared access",
    pillar: "family_access",
    quota: "trusted_contacts",
    skippable: true,
    need: "hours",
    deck: "people",
    minutes: 2,
    helps: "how to open this plan",
    self: v(
      "Can someone you trust open this plan?",
      "A plan only helps if the right person can reach it.",
      "Share your plan with one person",
      "They get their own secure access.",
    ),
    care: v(
      "Can someone besides you open {n}'s plan?",
      "A brother, a sister, or {n}.",
      "Share {n}'s plan with one person",
      "So it never depends on you alone.",
    ),
  },

  info({
    key: "contacts.backup",
    name: "Backup Contacts",
    need: "hours",
    deck: "home",
    minutes: 2,
    skippable: false,
    helps: "who to call next",
    self: v(
      "Is there a second person to call?",
      "In case the first can't be reached.",
      "Add a backup contact",
      "Two names is a safety net.",
    ),
    care: v(
      "Is there a second person to call for {n}?",
      "In case the first can't be reached.",
      "Add a backup contact for {n}",
      "Two names is a safety net.",
    ),
  }),
  info({
    key: "people",
    name: "Important People",
    need: "days",
    deck: "people",
    minutes: 3,
    helps: "who else should hear",
    self: v(
      "Would someone know who else to tell?",
      "Family, old friends, neighbors, work.",
      "Add one important person",
      "These are the names people forget in the moment.",
    ),
    care: v(
      "Would someone know who else to tell for {n}?",
      "Family, old friends, neighbors, church.",
      "Add one of {n}'s important people",
      "These are the names people forget in the moment.",
    ),
  }),
  info({
    key: "property",
    name: "Property & Vehicles",
    need: "days",
    deck: "home",
    minutes: 3,
    helps: "what to secure at home",
    self: v(
      "Would someone know what you own and where the keys are?",
      "A home, a car, a storage unit.",
      "Add your home or a vehicle",
      "The first thing people do is lock up and look after it.",
    ),
    care: v(
      "Would someone know what {n} owns and where the keys are?",
      "A home, a car, a storage unit.",
      "Add {n}'s home or a vehicle",
      "The first thing people do is lock up and look after it.",
    ),
  }),
  info({
    key: "documents.other",
    name: "Other Documents",
    need: "weeks",
    deck: "papers",
    minutes: 3,
    helps: "where the other papers are",
    self: v(
      "Could someone find your other key papers?",
      "Birth certificate, military record, taxes, deeds.",
      "Note where one paper is",
      "These are asked for again and again.",
    ),
    care: v(
      "Could someone find {n}'s other key papers?",
      "Birth certificate, military record, taxes, deeds.",
      "Note where one of {n}'s papers is",
      "These are asked for again and again.",
    ),
  }),

  wish({
    key: "wishes.carePrefs.advanceDirective",
    name: "Advance Directive",
    need: "emergency",
    deck: "care",
    minutes: 4,
    helps: "who can speak for medical care",
    self: v(
      "Have you chosen who would speak for you medically?",
      "Sometimes called a health care proxy.",
      "Note who would speak for you",
      "This is needed when you can't speak for yourself.",
    ),
    care: v(
      "Has {n} chosen who would speak for them medically?",
      "Sometimes called a health care proxy.",
      "Ask {n} who should speak for them",
      "This is needed if {n} can't say.",
    ),
  }),
  wish({
    key: "wishes.carePrefs.comfortVsTreatment",
    name: "Comfort vs Treatment",
    need: "emergency",
    deck: "care",
    minutes: 3,
    helps: "how to approach treatment",
    self: v(
      "Does someone know how you'd want to be treated if seriously ill?",
      "Comfort first, more treatment, or a balance.",
      "Share your approach to care",
      "There are no right or wrong answers.",
    ),
    care: v(
      "Does someone know how {n} would want to be treated if seriously ill?",
      "Comfort first, more treatment, or a balance.",
      "Ask {n} about comfort and treatment",
      "There are no right or wrong answers.",
    ),
  }),
  wish({
    key: "wishes.carePrefs.qualityOfLife",
    name: "Quality of Life",
    need: "emergency",
    deck: "care",
    minutes: 3,
    helps: "what quality of life means here",
    self: v(
      "Does someone know what quality of life means to you?",
      "What you'd want to still be able to do.",
      "Share what quality of life means",
      "It helps others decide the way you would.",
    ),
    care: v(
      "Does someone know what quality of life means to {n}?",
      "What {n} would want to still be able to do.",
      "Ask {n} about quality of life",
      "It helps you decide the way {n} would.",
    ),
  }),
  wish({
    key: "wishes.endOfLife.organDonation",
    name: "Organ Donation",
    need: "hours",
    deck: "final",
    minutes: 1,
    helps: "the organ donation decision",
    self: v(
      "Does your family know your choice on organ donation?",
      "Yes, no or partly. All are fine.",
      "Record your donation choice",
      "This decision can't wait, so knowing helps.",
    ),
    care: v(
      "Does someone know {n}'s choice on organ donation?",
      "Yes, no or partly. All are fine.",
      "Ask {n} about organ donation",
      "This decision can't wait, so knowing helps.",
    ),
  }),

  wish({
    key: "wishes.endOfLife.setting",
    name: "End-of-Life Setting",
    need: "emergency",
    deck: "final",
    minutes: 2,
    helps: "where care should happen",
    self: v(
      "Does someone know where you'd want to be near the end?",
      "Home, hospice, hospital, or wherever makes sense.",
      "Share where you'd want to be",
      "Preferences can change. This is only guidance.",
    ),
    care: v(
      "Does someone know where {n} would want to be near the end?",
      "Home, hospice, hospital, or wherever makes sense.",
      "Ask {n} where they'd want to be",
      "Preferences can change. This is only guidance.",
    ),
  }),
  wish({
    key: "wishes.endOfLife.afterDeath",
    name: "After-Death Preferences",
    need: "days",
    deck: "final",
    minutes: 2,
    helps: "burial or cremation wishes",
    self: v(
      "Does someone know if you'd want burial or cremation?",
      "Or if anything is already arranged.",
      "Share your after-death wishes",
      "This is one of the first decisions a family faces.",
    ),
    care: v(
      "Does someone know if {n} would want burial or cremation?",
      "Or if anything is already arranged.",
      "Ask {n} about after-death wishes",
      "This is one of the first decisions a family faces.",
    ),
  }),
  wish({
    key: "wishes.endOfLife.service",
    name: "Service or Remembrance",
    need: "days",
    deck: "farewell",
    minutes: 3,
    helps: "what kind of gathering to hold",
    self: v(
      "Does someone know what kind of gathering you'd want?",
      "Or that you'd rather not have one.",
      "Share what would feel like you",
      "Even one detail helps people get it right.",
    ),
    care: v(
      "Does someone know what kind of gathering {n} would want?",
      "Or that {n} would rather not have one.",
      "Ask {n} what would feel right",
      "Even one detail helps people get it right.",
    ),
  }),
  wish({
    key: "wishes.values.faith",
    name: "Faith & Spiritual Preferences",
    need: "days",
    deck: "farewell",
    minutes: 2,
    helps: "which traditions to honor",
    self: v(
      "Does someone know which traditions you'd want honored?",
      "Faith, culture or family customs.",
      "Share a tradition to honor",
      "Some customs happen within a day or two.",
    ),
    care: v(
      "Does someone know which traditions {n} would want honored?",
      "Faith, culture or family customs.",
      "Ask {n} about traditions",
      "Some customs happen within a day or two.",
    ),
  }),

  wish({
    key: "wishes.values.hardSituations",
    name: "Hard Situations",
    need: "days",
    deck: "heart",
    minutes: 4,
    helps: "how to handle disagreements",
    self: v(
      "Would your people know how to settle a disagreement?",
      "Who decides, and what matters more than being right.",
      "Say who should decide",
      "A few words now can protect relationships later.",
    ),
    care: v(
      "Does someone know who {n} would want to settle a disagreement?",
      "And what matters more than being right.",
      "Ask {n} who should decide",
      "A few words now can protect relationships later.",
    ),
  }),
  wish({
    key: "wishes.values.lovedOnesKnow",
    name: "What Loved Ones Should Know",
    need: "lasting",
    deck: "heart",
    minutes: 4,
    helps: "what you wanted them to know",
    self: v(
      "Have you said what you most want your people to know?",
      "Thanks, wisdom, a memory, an apology.",
      "Write one honest line",
      "You don't have to say everything.",
    ),
    care: v(
      "Has {n} shared what they want people to know?",
      "Thanks, wisdom, a memory.",
      "Ask {n} what they'd want to say",
      "Write it in {n}'s words, not yours.",
    ),
  }),
  msg({
    key: "messages.people",
    name: "Messages to People",
    need: "lasting",
    deck: "words",
    minutes: 5,
    helps: "there is a message waiting",
    self: v(
      "Have you left a message for someone you love?",
      "Written or on video. Short is fine.",
      "Start one message",
      "Even two sentences become a treasure.",
    ),
    care: v(
      "Has {n} left a message for someone?",
      "Written or on video. Short is fine.",
      "Record a message with {n}",
      "Hold the camera and let {n} talk.",
    ),
  }),
  msg({
    key: "messages.story",
    name: "Your Story",
    need: "lasting",
    deck: "words",
    minutes: 5,
    helps: "part of the life story",
    self: v(
      "Have you saved any of your story?",
      "One memory or turning point is a start.",
      "Tell one story",
      "Start with a place you remember well.",
    ),
    care: v(
      "Has anyone saved {n}'s story?",
      "One memory or turning point is a start.",
      "Record one story with {n}",
      "Ask about a place {n} remembers well.",
    ),
  }),
  msg({
    key: "messages.future",
    name: "Future Moments",
    need: "lasting",
    deck: "words",
    minutes: 5,
    helps: "words for a day still to come",
    self: v(
      "Have you left words for a day still to come?",
      "A wedding, a graduation, a hard day.",
      "Pick one future day",
      "You can write it later. Naming the day is enough.",
    ),
    care: v(
      "Has {n} left words for a day still to come?",
      "A wedding, a graduation, a hard day.",
      "Pick one future day with {n}",
      "Naming the day is enough for now.",
    ),
  }),
];

export const TASK: Record<string, CatalogTask> = Object.fromEntries(
  CATALOG.map((t) => [t.key, t]),
);

/** Whether a key read from storage or the server names a real task. */
export const isTask = (key: string): boolean =>
  Object.prototype.hasOwnProperty.call(TASK, key);
