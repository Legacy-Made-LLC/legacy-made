# Legacy Guided Planning System (LGPS): logic for review

**Draft. Nothing in the app imports this yet**, so it changes no screen and no saved data.

The LGPS sorts a plan with short decks of swipe cards, compares the answers with what is already saved, and picks one next step. This folder holds only the decisions, as plain TypeScript with no React and no network calls.

| File                          | What it holds                                                                    |
| ----------------------------- | -------------------------------------------------------------------------------- |
| `lib/guidance/catalog.ts`     | The 27 existing task keys plus `family.access`, with owner and caregiver wording |
| `lib/guidance/engine.ts`      | Evidence check, standing, decks, swipes, next step, reminder timing              |
| `lib/guidance/engine.test.ts` | 28 tests, including 22,400 combinations and 5,000 simulated people               |

## Rules

1. A swipe never marks anything complete. Only the person does.
2. What is saved outranks what was swiped.
3. Nothing already saved is hidden or deleted by a swipe.
4. "Couldn't load" never looks like "nothing saved": no cards until `loaded` is true.
5. Lock screens never show a name, a topic or what is missing.

## Before connecting it to a screen

- Store each answer as its own encrypted progress row, `lgps.sort.<taskKey>`. Saving a row replaces it whole. What someone knows goes in the section's own form, never in a separate note.
- Pass every save through `keepSaveInItsPlan` (`lib/savePlan.ts`).
- Set `loaded` only when progress, records, items, limits and the plan's key are all ready.

## How it fits with caregiver mode (1.5.0)

It is based on `main` and touches no file that the 1.5.0 branches change. It also type-checks against `feat/plan-delete`, where all 27 task keys match. Plan limits, plan records, keys, onboarding and the Plans tab all follow the 1.5.0 design.

## Proposed: the person a plan is about doesn't use a contact spot (L14)

Nothing here is built in the API. It is a proposal for review.

- A new column on `trusted_contacts`, such as `is_plan_subject` (boolean, default false).
- Set only by a separate "Invite Mom" action. The regular "Add trusted contact" never sets it.
- Allowed only on a `dependent` plan, and for one pending or accepted invitation at a time.
- The limit counts pending and accepted contacts that aren't the subject. Both the guard and the check inside the create transaction need this.
- `contactsCounted` and `canInviteSubject` in `lib/guidance/engine.ts` show the rule.
- `Mode` has a `subject` value, so the person a plan is about reads "you" and "your" instead of family wording. Only the owner can invite people.
