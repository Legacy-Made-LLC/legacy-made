# Legacy Guided Planning System (LGPS)

**Draft, and off by default.** With the switch off, Home is the same as on `main`, the `/guide` routes send people back to Home, and nothing extra is requested or saved.

The LGPS sorts a plan with short decks of swipe cards, compares the answers with what is already saved, and picks one next step.

## Trying it

```bash
EXPO_PUBLIC_GUIDED_PLANNING=1 npm run ios
```

The switch is `lib/guidance/flag.ts`. No build profile sets it.

## What's here

| Where                      | What it holds                                                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `lib/guidance/catalog.ts`  | The 27 existing task keys plus `family.access`, with owner and caregiver wording                                  |
| `lib/guidance/engine.ts`   | Evidence check, standing, decks, swipes, next step, reminder timing                                               |
| `lib/guidance/*.ts` (rest) | Encrypted answer format, the three-step path, which form a step opens, screen words                               |
| `hooks/guidance/`          | Loads and decrypts the plan, saves answers, remembers the current steps on device                                 |
| `components/guidance/`     | Home card, swipe cards, start / what's next / look / check screens, whole plan, reminder question, the "Done" bar |
| `app/(app)/guide/`         | The routes. The form routes show the app's existing form screens, unchanged                                       |
| `lib/guidance/*.test.ts`   | 137 tests, including 22,400 combinations and 5,000 simulated people                                               |

One existing file changes: `app/(app)/(tabs)/home.tsx`. The guidance card and quick actions move into a `todaysGuidance` constant, and the guided card shows in their place when the switch is on, the person can edit the plan, and no backup prompt is due. If something it needs can't load, today's card shows instead.

## How answers are saved

- Each answer is its own progress row, `lgps.sort.<taskKey>`, holding `{ sort: { ct, iv, v } }` encrypted with the plan's key. The existing progress endpoint already accepts this, so there is no API or database change.
- Without the key, nothing is sent. Saves go through `keepSaveInItsPlan` and run one at a time per plan.
- "Doesn't apply to me" uses the existing `not_applicable` status.
- "Done" flushes the form's own autosave, then marks that one entry finished. The section stays as it was unless the person ticks it.
- The current three steps are kept in MMKV per plan, not on the server.

## Planning for someone else

- `lib/guidance/person.ts` works out whose plan it is. On `main` that means a shared plan the person can edit. It also reads the 1.5.0 plan fields (`planType`, `forName`, `forCalledName`), so a managed plan is recognised once those exist, with no change here.
- Cards, steps and headings use the person's name. "Not sure", and any wish, opens a conversation starter (`ask.ts`) before the form.
- A helper isn't offered "Shared access", because only an owner can invite. On a full plan they are told it's full and never see a paywall.
- People who can only view keep today's Home, with no cards.

## The whole plan

`/guide/plan`, opened from Home. It lists all 28 parts (27 for a helper) with where each one stands, in the app's own order. It only shows and opens: each row leads to that section's normal screen.

## The reminder question

- Asked once, the first time someone taps "That's enough for today". It is skipped when reminders already arrive, were turned off, or were already asked about by the existing pop-up. Showing it also keeps that pop-up away.
- It uses the existing preferences endpoint and scheduler. "Remind me" saves how often and asks for permission. The time of day isn't changed.
- Reminders are on by default on the server, so "No thanks" saves them as off.

## The check-in

- Home asks "Is this still right?" about sections that are complete, or saved and usable, after a while: contacts, accounts and insurance after 180 days, other information and wishes after 365. Messages and shared access never.
- Three at most, longest ago first, and only when no step is waiting (`dueForReview`). Never for someone who can only view.
- "Still right" saves `checkedAt` in the encrypted answer row. "Something's changed" opens the section, and only an actual edit counts. Without one, or after "Not now", it asks again in two weeks.
- The clock starts from the latest of: marked complete, "Still right", or an edit to anything in the section.
- A finished section is never reopened or changed by a check-in.

## Whose words a wish is in

- After a wish is saved on someone else's plan, the next screen offers "Mom's own words or choices" or "My best understanding". Neither is preselected, and it can be left blank.
- The mark is saved in the encrypted answer row with the wish's `updatedAt`. If the wish is edited later, the mark no longer counts.
- It shows under that wish on the whole-plan page, where it can also be added or changed later. The wish forms themselves aren't changed.

## With sign-up

- The cards read who the plan is for from the plan itself, so nothing is asked twice. They never open during sign-up. They start on Home.
- A first contact saved at sign-up counts, so email takes that card's place.
- In 1.5.0, a caregiver who answers "That's me" to "who takes the lead?" can name a backup, which is saved under Primary Contacts with `isPrimary: false`. The form's own default is also `false`, so the two can't be told apart. On someone else's plan, unless a contact is marked "Contact first", Home says family would know "who can step in" instead of "who to call first".

## Links

`audit.test.ts` follows every link the guide opens and checks that the screen file exists, so a renamed screen fails a test. The tab for sharing is read from the tabs that are really there: `family` today, `plans` in 1.5.0.

## Not included yet

- Knowing that the person joining is the one the plan is about. Until an invitation can say so, they see their own name ("for Linda") instead of "you".
- Inviting the plan's subject, the handover, and what happens after a death.
- Reminders that slow down when they go unopened, and new reminder wording. Both would be in the API's scheduler. The rule is written and tested here as `decideNudge()`.
- The "What brought you here?" screen.
- Analytics events.

## What has been checked

Type check, lint and all 861 tests pass on the combined branch. Before it was combined, the real screens were also run in a browser with a stand-in server: the whole path from first swipe to third step, Undo, early stop, wishes, messages, inviting someone, the free limit, slow and failed connections, a small screen, enlarged text, all 28 sections, a helper on a shared plan, a managed plan, a full plan, view-only access, the check-in, whose words a wish is in, and the switch off. The iPhone and Android bundles build.

Each new card is also announced to a screen reader.

**Not checked:** a real iPhone or Android phone, the real server, VoiceOver, the system text-size setting.

## Rules

1. A swipe never marks anything complete. Only the person does.
2. What is saved outranks what was swiped.
3. Nothing already saved is hidden or deleted by a swipe.
4. "Couldn't load" never looks like "nothing saved": no cards until `loaded` is true.
5. Lock screens never show a name, a topic or what is missing.

## How it fits with caregiver mode (1.5.0)

This branch (`claude/lgps-1.5.0`) is the guidance work combined with `claude/caregiver-1.5.0`. The two merged without conflicts. One change was needed: guidance waits for the key of the plan on screen (`isActivePlanReady`), so it also works for an invited helper who has no plan of their own. Plan limits, plan records, keys, onboarding and the Plans tab all follow the 1.5.0 design.

## Where it lives: the one card on Home

`homeCard()` takes the place of the "Continue where you left off" chain in `hooks/useHomeGuidance.ts`, which is untouched and still used when the switch is off. Onboarding doesn't change, and nothing opens by itself. The first match wins:

1. `backup`: the existing backup prompt, from `useKeyBackupNudge`
2. `review`: they already use the app, so show what's saved first
3. `begin`: nothing sorted yet
4. `resume`: stopped partway through a deck
5. `finish`: something half saved
6. `step`: the best next thing from their answers
7. `next_deck`: that chunk is finished
8. `waiting`: only things they put off are left
9. `done`

"Add a trusted contact" becomes an ordinary step (`family.access`) instead of its own card. How far someone got in a deck is worked out from their answers, so there is nothing extra to store. Loading, view-only and after-a-death states come before all of these.

## Three cards at a time

- No set has more than three cards (`MAX_CARDS`). The first one asks who would step in first, then main accounts and insurance. If sign-up already has a contact, email takes that card's place.
- Two "Not yet" answers with nothing else in the set end it early (`enoughForNow`), because another question wouldn't change the suggestion. The person goes straight to one step.
- Cards left behind that way come back together as "A few we skipped", after the other sets.
- Wills and "What Matters Most" wait until one thing is saved. The hardest topics wait for five (`after` in `DECKS`).

## Matching what the forms save

- A pet, device or message keeps its name in the entry's `title`, not in `metadata`. A blank name is saved as "Draft", so "Draft" never counts as a name.
- "How to Access" on email, passwords and devices is saved as `notes`.
- A new entry starts as a draft. A guided step ends with a "Done" button that marks that entry finished. It never marks the section complete.
- Section names in `catalog.ts` are the app's own titles from `locales/en/owner`.

## Proposed: the person a plan is about doesn't use a contact spot (L14)

Nothing here is built in the API. It is a proposal for review.

- A new column on `trusted_contacts`, such as `is_plan_subject` (boolean, default false).
- Set only by a separate "Invite Mom" action. The regular "Add trusted contact" never sets it.
- Allowed only on a `dependent` plan, and for one pending or accepted invitation at a time.
- The limit counts pending and accepted contacts that aren't the subject. Both the guard and the check inside the create transaction need this.
- `contactsCounted` and `canInviteSubject` in `lib/guidance/engine.ts` show the rule.
- `Mode` has a `subject` value, so the person a plan is about reads "you" and "your" instead of family wording. Only the owner can invite people.
