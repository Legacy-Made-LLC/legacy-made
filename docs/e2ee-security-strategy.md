# Legacy Made — Security & Encryption Strategy

_Internal Reference Document · v2.1 · Confidential_

---

> **Purpose:** This document defines Legacy Made's approach to data security and end-to-end encryption. Part One is written for product stakeholders and future team members. Part Two provides the technical detail of the implementation as built. Part Three documents design decisions and divergences from the original specification.

---

# PART ONE — Strategic Overview

---

## 1. Why Security Is Central to Legacy Made

Legacy Made asks people to share the most sensitive information of their lives — financial accounts, legal documents, digital access details, and personal messages intended for people they love. This is not productivity data or social content. It is irreplaceable, deeply personal, and consequential in ways that extend beyond the user's own lifetime.

As an early-stage startup with a small team and no established reputation, Legacy Made cannot rely on brand trust or institutional credibility to reassure users. The security architecture itself must carry that weight. Users need to know — not just believe — that their data is truly theirs.

The decision to implement end-to-end encryption from the outset, rather than retrofitting it later, reflects both a product conviction and a practical reality: it is far simpler to build correctly now than to migrate thousands of users' data to an encrypted architecture later.

---

## 2. Core Security Principles

| Principle                        | Description                                                                                                                      |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Data belongs to the user**     | Legacy Made's servers store encrypted ciphertext. Without the user's key, the data is meaningless — including to Legacy Made.    |
| **Encryption covers everything** | All personal data — text fields, images, documents, and video — is encrypted before it leaves the user's device.                 |
| **Transparency over trust**      | Where Legacy Made does hold keys (account recovery), users are given a clear, plain-language explanation before opting in.       |
| **No passwords stored**          | Users are guided to record where and how to find passwords, not the passwords themselves. Legacy Made is not a password manager. |
| **Architecture over promises**   | Security guarantees are built into the system design, not asserted in marketing copy.                                            |

---

## 3. What Is Encrypted

All personal user data is end-to-end encrypted. This includes:

- **Text fields** — names, account details, personal notes, wishes, and messages
- **Documents** — PDFs, scans, and any uploaded files
- **Images** — photographs and other image uploads
- **Video** — personal legacy messages and recordings

Encryption happens on the user's device before data is transmitted. Legacy Made's servers and storage infrastructure (Cloudflare R2, Neon) receive and store only encrypted bytes. No plaintext personal data ever resides on Legacy Made's servers.

**What remains unencrypted (by design):**

- Structural metadata: entry IDs, plan IDs, task keys, sort order, completion status, timestamps
- Metadata display schemas (field labels and ordering — no user content)
- User public keys

---

## 4. Media Storage

All media — images, documents, and video — is stored in Cloudflare R2, Legacy Made's object storage provider. Video is stored as standard MP4 files and played back natively on device. No third-party video platform (such as Mux) is used.

This decision was deliberate. Managed video platforms require server-side transcoding, which means decrypting video before processing — fundamentally incompatible with end-to-end encryption. Storing MP4 files directly in R2 preserves the encryption guarantee, eliminates a vendor dependency, and reduces ongoing cost.

**Encrypted file format on R2:**

```
[12-byte IV][ciphertext + GCM authentication tag]
```

Each file is a single binary blob. The IV is prepended as a header, not stored separately. This ensures the IV is always available for decryption and cannot be separated from the ciphertext.

---

## 5. Account Recovery

End-to-end encryption presents an inherent tension: if only the user holds the key, a lost key means permanently lost data. For a product whose purpose is ensuring critical information survives difficult circumstances, this would be an unacceptable failure mode.

Legacy Made addresses this through an optional, transparent account recovery program. Users who opt in allow Legacy Made to hold a securely stored recovery key that can be used to restore access to their plan if their device is lost and no other backup exists.

> **Important:** Opting into account recovery necessarily gives Legacy Made the technical ability to decrypt a user's data. This is explained clearly at the point of opt-in. Users who do not opt in retain complete zero-knowledge encryption — Legacy Made cannot access their data under any circumstances.

Users who do not opt into Legacy Made recovery have an alternative backup option:

- **Recovery document** — a 12-word BIP-39 mnemonic rendered as a branded PDF (with QR code), generated entirely on-device. The mnemonic derives a wrapping key that encrypts the DEK; the encrypted blob is stored on the server, but the mnemonic itself never leaves the device. Recovery requires both the mnemonic and Clerk authentication — the document alone cannot access data.

### Recovery Detection

When a returning user signs in on a device that has no local encryption keys, the app checks whether E2EE is already enabled for their plan via `GET /encryption/plans/{planId}/status`. If E2EE is enabled, the app presents a recovery prompt instead of silently generating new keys (which would orphan all previously encrypted data). The user can choose from any available recovery method — escrow, recovery document, or device linking — or start fresh with new keys (with a clear warning that previous data will be unrecoverable).

This detection is handled in `CryptoProvider.initializeKeys()` and exposed as `needsRecovery` on the crypto context. The app layout intercepts this state and redirects to a full-screen recovery prompt before rendering any app content.

---

## 6. Multi-Device Access

Users may access Legacy Made across multiple devices. Each device generates its own unique key pair — private keys never leave the device they were created on. The shared DEK is wrapped separately for each device's public key.

Adding a new device works as follows:

- **If account recovery (escrow) is enabled** — the new device authenticates via Clerk, the server decrypts the DEK via KMS and returns it over TLS. The new device generates its own key pair, stores the DEK locally, and registers its public key. Seamless, no user action beyond authentication.
- **If account recovery is not enabled** — the user initiates a device-linking session. The new device generates a key pair, registers its public key, and displays a session code. The user enters this code on their existing device, which wraps the DEK with the new device's public key and stores it on the server. The new device polls for the wrapped DEK and unwraps it locally. No private key material ever passes through the server.
- **From recovery context** — if the app detects a returning user without local keys (see Section 5, Recovery Detection), device linking is offered as one of the recovery options. Navigation passes `?mode=receive` to default the device-linking screen to receive mode. On successful DEK transfer, recovery state is automatically cleared.

---

## 7. Trusted Contact Sharing

Legacy Made allows users to share their plan with trusted contacts — family members or designated individuals who should have access to the user's information.

Sharing requires that the trusted contact has an active Legacy Made account. This is a deliberate design decision: sharing encrypted data requires an exchange of cryptographic keys, and that exchange requires both parties to be registered.

**How sharing works:**

1. The plan owner accepts a trusted contact
2. The owner's device fetches all of the contact's public keys (one per device)
3. The plan's DEK is wrapped with each of the contact's public keys
4. Wrapped DEK copies are stored on the server
5. The contact can decrypt on any of their devices using the matching private key

The content itself never changes — the same ciphertext is read by different parties, each using their own DEK copy.

If a trusted contact's access is revoked, all of their server-side DEK copies are deleted immediately. They can no longer access any new or updated data. Data already accessed and cached on their device before revocation is outside Legacy Made's technical control — an inherent limitation of any sharing system.

---

## 8. Access Upon Passing _(Future Feature)_

The ability to deliver a user's plan to designated contacts after the user has passed is a planned future capability. It is not included in the current release.

When this feature is introduced, it will require Legacy Made to hold an escrow key for delivery — similar to the account recovery mechanism. Users will be informed of this clearly before setting it up. The cryptographic architecture already supports this; it is a product and policy decision to be made when the feature is prioritized.

---

## 9. What Legacy Made Does Not Do

- Store passwords — users are guided to record locations and retrieval instructions instead
- Read user data — all content is encrypted before it reaches Legacy Made's infrastructure
- Use managed video platforms that require server-side decryption
- Offer SOC 2 certification at this stage — this is a future milestone tied to enterprise expansion

---

---

# PART TWO — Technical Implementation (As Built)

---

## T1. Stack Context

| Component          | Detail                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------- |
| **Database**       | Neon (PostgreSQL) with Drizzle ORM and Row Level Security                                         |
| **API**            | NestJS — all encryption/decryption logic invoked on-device; server handles key storage and escrow |
| **Auth**           | Clerk — OTP-based, passwordless. No stable secret for key derivation.                             |
| **Storage**        | Cloudflare R2 — images, documents, video (MP4). Presigned URLs for access control.                |
| **Mobile**         | Expo (React Native) with `react-native-quick-crypto` for crypto primitives                        |
| **Secure Storage** | `expo-secure-store` — iOS Keychain (`AFTER_FIRST_UNLOCK`) / Android Keystore                      |
| **Key Management** | AWS KMS — holds Legacy Made's recovery key for escrow                                             |
| **Video**          | No managed platform. MP4 stored encrypted in R2, decrypted and played natively on device.         |
| **BIP-39**         | `@scure/bip39` — audited library for mnemonic generation/validation (recovery document)           |
| **PDF Generation** | `expo-print` — client-side HTML-to-PDF rendering for recovery documents                           |
| **QR Code**        | `qrcode` npm package — SVG generation for embedding in PDF templates                              |

---

## T2. Encryption Primitives

### Symmetric Encryption — Content & Files

All content (text fields, files, video) is encrypted with **AES-256-GCM** using a per-plan Data Encryption Key (DEK).

- **Key size:** 256 bits (32 bytes)
- **IV size:** 12 bytes (96 bits), randomly generated per encryption operation
- **Authentication:** GCM provides built-in integrity — tampered ciphertext fails to decrypt

### Asymmetric Encryption — DEK Wrapping

Each device has an **RSA-OAEP-2048** key pair with SHA-256 hash.

- **Key generation:** `react-native-quick-crypto` (QuickCrypto)
- **Private key format:** PKCS8 DER (~1218 bytes, stored as base64 in SecureStore)
- **Public key format:** SPKI DER (stored as base64, registered on server)
- **DEK wrapping output:** ~344 characters base64 (256-byte RSA ciphertext)

### Envelope Encryption — The Core Pattern

1. **Generate DEK** — random 256-bit AES key, created client-side on first use
2. **Encrypt content** — all user data encrypted with DEK using AES-256-GCM
3. **Wrap the DEK** — DEK encrypted with RSA-OAEP using recipient's public key. Multiple wrapped copies may exist (one per device, per trusted contact, plus optional escrow).
4. **Store** — encrypted content in R2/Neon; wrapped DEK copies in Neon. Nothing plaintext.
5. **Decrypt** — device fetches its wrapped DEK copy, unwraps with local private key, decrypts content with DEK.

---

## T3. Key Generation & On-Device Storage

Because Clerk uses OTP-based passwordless authentication, there is no stable user secret from which a key can be derived. Keys must be generated and stored.

### First Launch (Automatic, Silent)

When a user first authenticates, `CryptoProvider` automatically:

1. Generates an RSA-OAEP-2048 key pair via `generateKeyPair()`
2. Generates a 256-bit AES-GCM DEK via `generateDEK()`
3. Stores both in `expo-secure-store`:
   - `e2ee_private_key` — private key (PKCS8 DER, base64)
   - `e2ee_public_key` — public key (SPKI DER, base64)
   - `e2ee_plan_dek_<userId>_<planId>` — the plan's raw DEK (32 bytes, base64)
   - `e2ee_key_version` — server-assigned version number
4. Calls `POST /encryption/setup` to:
   - Register the public key on the server
   - Store a wrapped DEK copy (owner type) on the server
   - Enable E2EE for the user's plan
5. The server assigns a `keyVersion` for this device's key pair

### Several Plans per Account (1.5.0+)

An account can own several plans (the user's own and plans they manage for other people). Each plan has its own DEK. A device still has one RSA key pair.

**Getting a plan's DEK on a device** (`resolveOwnedPlanDEK` in `lib/crypto/planKeys.ts`):

1. The DEK stored on the device for that plan (`e2ee_plan_dek_<userId>_<planId>`) is used as is.
2. Otherwise the device has up to two candidates:
   - the server's `device` copy wrapped for this device's key version
   - the single DEK an app version before 1.5.0 stored (`e2ee_dek`), which is a candidate:
     - only for the account's original plan: the only plan older versions knew, which `GET /plans/me` is pinned to. The API marks it (`isOriginalPlan`); `findOriginalPlanId` in `lib/planDeletion.ts` reads the mark, and falls back to the oldest plan for an API that predates plan deletion. When the original plan is deleted or gone for good, no plan is marked and the DEK is a candidate for none. The code still calls this plan "the oldest plan" (`oldestOwnedPlanId`, `isOldestOwnedPlan`), from the time before a plan could be deleted.
     - never for a second plan: the first match is recorded in `e2ee_legacy_dek_plan`
     - not on a device whose key the server has deactivated
3. A candidate is checked against the plan's encrypted items (entries, wishes, messages). AES-GCM only decrypts with the key an item was encrypted with, so an item that opens was encrypted with that key. Every item is tried before a key is ruled out, and an item that isn't in the app's encrypted format is skipped. The check shows a key is in use on the plan; it doesn't show who put the item there (see "What the check doesn't cover").

| Candidates                              | Kept                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server copy and pre-1.5.0 DEK, same key | That key, with no check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Both, different keys                    | The pre-1.5.0 DEK, unless it opens none of the plan's items and the server copy opens one. When neither opens anything the plan holds, the plan is locked                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Server copy only                        | The server copy, unless the plan holds encrypted items and it opens none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Pre-1.5.0 DEK only                      | The DEK, unless the plan holds encrypted items and it opens none. When another device has a `device` copy (one under a different key version, whether or not the server still lists this device's key), it must open an item: a plan with nothing encrypted can't be checked, and stays locked. A copy under this device's own key version that it can't read doesn't count. Adopting the DEK replaces it only when the DEK has opened an item; when the plan had nothing to check, the unreadable copy stays until recovery or device linking stores a new copy for this device |
| Neither                                 | The plan is locked on this device                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

- **Why a server copy is checked.** Any signed-in session can read this device's public key and store a `device` copy for it (`POST /encryption/deks`), wrapping a key of its own. The server doesn't record who stored a copy and can't tell which key it wraps.
- **What the check covers.** The upgrade from a version before 1.5.0. The key the device already holds wins over a different server copy as long as it opens one of the plan's items, and the wrong copy is replaced. When a plan's DEK is resolved this way (`resolveOwnedPlanDEK`), a copy that opens none of the encrypted items the plan holds is not kept. The one exception is the table's first row: a server copy that is the same key as the device's pre-1.5.0 DEK is kept with no check. A plan that holds no encrypted item can't be checked (see below). Plan setup and recovery don't check a key the device didn't hold before; they only protect a working key the device already holds (see "Creating a plan" and "Backups and recovery" below). Device linking does check the keys it receives (see T7).
- **What the check doesn't cover.** It is not authentication:
  - The API stores item contents without reading them, so the session that planted a copy can also add an item encrypted under the same key. A device with no key of its own for the plan then accepts the copy.
  - A plan with nothing encrypted in it can't be checked, so a planted copy for such a plan is accepted.
  - The same holds for a copy that arrives during device linking (see T7).
  - Closing this needs devices to confirm each other (authenticated key distribution: the linking code carries a fingerprint of the new device's public key, and copies are signed by a device the owner already trusts). That is not built.
- **Known costs of the check.** A refused key isn't remembered, so a plan that stays locked reads its three item lists each time the app tries again. When several plans are resolved together and one plan's items can't be read, the whole pass fails. Device linking shows the error and the person starts again, and the recovery screen falls back to its manual options (offering both the recovery document and Legacy Made recovery, since it couldn't check which exist). A pass that runs inside a mutation (turning on Legacy Made recovery, saving a recovery document) is tried once more, the default for mutations (`lib/queryClient.ts`). Not every mutation keeps that default: creating a plan is never sent twice (`retry: false`).
- **Why the pre-1.5.0 DEK alone is adopted.** Versions before 1.5.0 left a plan with no `device` copy when they saved a recovery document (the save replaced every copy), while each device kept the DEK. The second device of such an account to upgrade finds the first one's copy already back, so it has to show its key is the plan's.

After the pre-1.5.0 DEK is adopted, the device uploads its own `device` copy (`uploadOwnDeviceCopy`), so the server can give the DEK back to it later. When the plan's data showed the server's copy for this device to be a different key, that copy is replaced with the device's own.

**A device wraps a plan's DEK only for its own key.** The server's list of an account's device keys is not proof that a key belongs to one of the owner's devices: any signed-in session can register a key, and device linking registers the new device's key before the code is confirmed. So an owner's device never wraps a plan's DEK for "every active device key" of its own account. (Sharing with a trusted contact still wraps for every device key the contact's account lists, as 1.4.0 does.) The public key used is one this device holds the private half of: the public key stored on the device when it matches the server's record at this device's key version, or the server's record once a test wrap and unwrap shows it pairs with the private key (devices linked by versions before 1.5.0 stored only the private half). A record that fails both is another device's key, and the device uploads nothing under that key version. Another device is meant to get a plan's DEK through device linking (with the code), Legacy Made recovery, or the recovery document. The app has no other path, but the server can't enforce that: see "What the check doesn't cover" above and the limits listed under T7.

**Creating a plan:**

- Account with device keys: the app generates the DEK, wraps it for this device's key, and sends that copy with `POST /plans`. The API requires at least one copy, each for a different active device key. The plan is locked on the owner's other devices until they link again or use a recovery method.
- Account with no keys (its first plan): the plan is created without a DEK, and `CryptoProvider` runs the first-launch setup above for it.
- A plan that has no DEK yet on an account that already has keys: `setUpPlanEncryption` makes one and stores a copy for this device. `POST /encryption/setup` accepts any plan that has no DEK copy and refuses one that has (`409`), so exactly one device establishes a plan's key. When the server already has a copy for this device, `setUpPlanEncryption` takes it as the plan's DEK, with one exception: a device that holds a different DEK for the plan, and whose DEK opens one of the plan's items, keeps its own and replaces the server's copy. With no item to check against, the server's copy wins, which is the same limit as the check above.

**What "needs recovery" means:** the plan that is open has encryption turned on and this device can't get its DEK. It is judged per plan, not per account.

**Backups and recovery cover plans one by one:**

- Escrow (Legacy Made recovery) is set plan by plan. Each owned plan has its own switch: on means escrow holds a copy of that plan's DEK, off means it holds none.
  - The switch is on the Legacy Made recovery screen (one row per owned plan; an account with one plan sees a single on/off) and on the plan's page. All three are driven by `usePlanEscrowSwitch`, and so by one mutation (`useSetPlanEscrowMutation`): the per-plan rows and the plan's page through `PlanRecoverySwitch`, the one-plan layout of the recovery screen directly. Each reads a change's progress and failure from the mutation cache by plan (`mutationKeys.crypto.planEscrow`), so every place a plan's setting is shown agrees, also about a change paused while offline. A failure is removed from that cache once it no longer applies: a newer change for the plan ended without failing, or the plan has the setting that was asked for (`clearPlanEscrowFailures` in `lib/escrowPlans.ts`). Only the plan's owner sees it; a trusted contact never does.
  - A plan with the switch off is the owner's choice. The app never reports it as a gap, and backup status has no "not covered" list for escrow (`escrow.plans` gives each plan's setting and the date it was turned on).
  - Turning a plan on needs its DEK, so it can only be done on a device that unlocks the plan. Turning it off needs no key, and asks for confirmation because it removes a way back in: the same question from a plan's switch and from the one-plan layout (`confirmTurnOffPlanRecovery`).
  - A new plan starts with the setting of the user's own plan, or of the oldest plan the account owns when it has no own plan (`newPlanStartsWithEscrow` in `lib/escrowPlans.ts`, applied by `startNewPlanEscrow` in `lib/crypto/planEscrow.ts`). An account's first plan starts off. The default is skipped, and the plan starts off, in two cases: a plan found after a create request whose answer was lost (the app can't tell it is the plan it made a key for, so that key isn't used), and an account with no active device key (the plan is created without a DEK). Otherwise it is best effort: a failure is logged and leaves the new plan's switch off, where the owner can turn it on.
  - The API sends one security email for each plan turned on or off.
- The home screen's backup suggestion (`useKeyBackupNudge`) is about the plan that is open: it can show when that plan has neither escrow on nor a recovery document that opens it (`isPlanBackedUp` in `lib/escrowPlans.ts`). Its state is kept per plan, so a plan left without a backup on purpose is brought up on that plan and never on the owner's other plans. With several owned plans the suggestion names the plan.
- A recovery document wraps every plan's DEK that exists when it is made, under one set of 12 words. The words aren't kept, so a plan added later is not covered until the user makes a new document. Backup status lists the plans the document doesn't cover (`recoveryPhrase.uncoveredPlanIds`).
- Recovery (escrow, document, device linking) restores every plan it can. Escrow recovery is offered when at least one owned plan has it on, and restores only the plans that do; a plan that stays locked brings up the recovery screen when it is opened, with the other ways to restore it. Recovery keeps the device's key pair when the server still lists it as active, so plans the device already unlocks keep working, and registers a new key pair only otherwise.
  - Legacy Made recovery and the recovery document don't overwrite a working key (`adoptRecoveredPlanDEK`): when the device already holds a different DEK for a plan and that DEK opens one of the plan's items, the device keeps its own and uploads a copy of it. A recovery copy is something any signed-in session can replace (`POST /encryption/escrow` is an upsert), so it must not displace a key that is opening the plan. With no item to check against, or on a device that holds no DEK for the plan, the recovered key is taken as it comes: the same limit as the check above.
    - The person is told when this happens: the result screen says the plan is ready on the device, that its backup didn't match the key already there, and how to replace the backup if everything in the plan shows on the device (turn Legacy Made recovery off and back on, or create a new recovery document). The device kept its key because it opened one of the plan's items, which doesn't prove the backup is the wrong one, so the screen doesn't tell the person to replace it outright. Legacy Made recovery that ran by itself from the recovery screen shows no result screen, so there the mismatch is only logged.
    - A device upgraded from before 1.5.0 may still hold its DEK where older versions stored it. When the oldest plan is among the plans recovered, `keepRecoveredPlanDEKs` moves that key to it first, under the rules of `resolveOwnedPlanDEK`, so a recovered key can't take the place of one that works on the device. If that step can't read the plan's items, the oldest plan is reported as not restored and the other plans go on.
    - A device whose key was deactivated never gets that DEK back. Registering its new key retires the pre-1.5.0 DEK first (`retireLegacyDEK`, called from `prepareDeviceKeyForRecovery`): once the device has an active key again, nothing else would tell it apart from a device that was never reported lost. This holds whether or not the oldest plan is among the plans recovered. The DEK stays in the keychain, marked as belonging to no plan.
    - Plans are kept one by one. A plan whose key isn't on the device afterward (its items couldn't be read to check a key the device already held, or the key couldn't be stored) is reported as not restored; the others still come back. A plan whose key is on the device counts as restored even if the upload of the device's copy failed: the plan opens, and when the server has no copy for this device's key, the copy is uploaded the next time the plan is opened (`uploadOwnDeviceCopy`). A copy the server already holds for this device's key is not replaced by that later upload.
  - The recovery screen waits for the plan list. When the list failed to load it can't tell which copies are for the person's plans, so it offers every option and runs its check if the list loads. The Legacy Made recovery and recovery document screens read the list again when a restore is started without it, through the query client (`PlanProvider`'s `refetch`), which doesn't wait for a connection: offline the person gets the "couldn't load your plans" notice at once, and when the list did load they are asked to try again. Device linking starts the same read without waiting for it, and shows the notice either way.
- Device linking: the existing device wraps every owned plan's DEK for the new device's key.

**A deleted plan** (the owner deleted it; the API keeps it for 30 days and then removes it for good):

- The app keeps the plan's DEK on the device. A plan restored within its 30 days opens with it, and nothing prunes the keys of plans that were removed for good (a follow-up; the DEK of a plan whose data no longer exists opens nothing).
- The deleted plan leaves the owned plans, so nothing in the app reads its data while it is deleted. The copies the server already holds stay as they were, so a device or backup that could open the plan before can open it again once it is restored. The server hides those copies until then and hands none out.
- Two key changes reach deleted plans too, with the DEKs this device holds (`lib/crypto/deletedPlanKeys.ts`; the list comes from `GET /plans/deleted`):
  - **A device is linked.** After the owned plans, the sending device stores a `device` copy for the new device of each deleted plan whose DEK it holds. A restored plan then opens on the new device as well. Best-effort: a failure is logged and the link still completes.
  - **The recovery document is replaced or removed.** A new document also wraps the DEK of each deleted plan held here, in place of that plan's older recovery copy, and removes the recovery copy of a deleted plan whose DEK isn't here. Removing the document removes the deleted plans' recovery copies with the rest. Without this, a restore would bring back a copy for a document the person no longer has, and the plan would count as covered.
    - A new document reads the deleted plans before it makes anything, and stops if it can't: the old document is then unchanged and the person tries again. After that, each deleted plan is handled on its own. One that fails doesn't undo the document; the screen says how many weren't updated and to make a new document after restoring one.
    - Removing the document handles the deleted plans first, then the owned ones. The screen offers "disable" for as long as an owned plan holds a copy, so a failure at any point leaves a way to try again. A deleted plan the server no longer knows (404) counts as done.
    - A new document treats a 404 the same way, after sending the change once more: the first 404 to a replaced copy (`PUT /encryption/deks`) can also mean the plan was being restored at that moment, and the second call then updates the restored plan.
    - The coverage the screens show is about owned plans only. A restored plan is covered or not by what was done while it was deleted.
    - Known limit: these screens need an owned plan. An account whose plans are all deleted can't replace or remove its document, or link a device, until it restores a plan or starts one.
  - Legacy Made recovery is not touched while a plan is deleted: the plan comes back with the setting it had.
- When the deleted plan was the one in use, the app goes on with another owned plan and forgets the deleted one as the plan in use (`forgetOwnedPlan`), so restoring it later puts it back in the list without opening it. A restore forgets it as well, for a plan that was deleted on another device, and remembers the plan in use at that moment (`keepOwnedPlanInUse`): with nothing remembered the user's own plan is the one in use, so restoring it would otherwise open it.
- Delete and restore are in `useDeletePlanMutation` and `useRestorePlanMutation`; what the screens say is in `lib/planDeletion.ts`.

**A device whose key the server deactivated** (reported lost from another device in My Devices):

- It keeps the DEKs it holds, so the owned plans it already unlocks still open. It can't add a plan it could use (with no active device key left on the account, the plan is created without a DEK and its setup then stops), and it never registers a new key by itself:
  - Plan setup and the first-plan setup stop with `DeviceKeyRevokedError`.
  - The recovery screen checks the device's key (`isDeviceKeyDeactivated`) before it tries Legacy Made recovery by itself. On a deactivated device it doesn't try, and lists Legacy Made recovery as one of the choices instead.
  - Device linking's receive mode starts by itself only when the person has just chosen "Link from Another Device" in the app (`lib/linkReceiveStart.ts`, a one-time in-memory request). Opened any other way, such as a link from outside the app, it waits for the button.
- The way back is started by the person: My Devices shows "Set Up This Device Again" on that device, which opens the recovery choices (`/settings/recovery?reason=deactivated`). Nothing is tried automatically there.
- Each choice registers a new key pair for the device. Legacy Made recovery and the recovery document also upload the device's copy of each plan they cover; the copy of any other plan the device unlocks is uploaded the next time that plan is opened (`uploadOwnDeviceCopy`).
- Device linking in receive mode, on a device that already unlocks every owned plan (or an account that owns none), has nothing to receive: it registers the new key and uploads the device's own copies, and no second device takes part.
- **What this means for "Report Lost".** Deactivating a key deletes the DEK copies stored for it (the account's own plans and plans shared with the account), and the app's own paths stop wrapping DEKs for it. The server doesn't refuse a new copy for a deactivated key (`POST /encryption/deks` checks no key). It does not lock out a device that is still signed in and still holds its DEKs:
  - Owned plans the device already unlocks keep opening, because their DEKs are on the device.
  - Plans shared with the account stop opening there the next time the app comes back from the background or restarts: a shared plan's DEK is held in memory only and fetched from the server again each time, and the copy is gone.
  - A device still on a version before 1.5.0 when it was deactivated doesn't adopt its pre-1.5.0 DEK after upgrading, so its plan is locked until it is set up again.
  - Whoever holds the device while it is still signed in can set it up again. Keeping it out takes ending its session, which Report Lost does from 1.5.0 (below).
- **Report Lost also signs the account's other devices out (1.5.0).**
  - The confirmation in My Devices (`lib/reportLost.ts`) says that the lost device is signed out and that the person's other devices are signed out too, keep their access, and sign in again. Only after that does the request carry `signOutOtherDevices: true`, and the API ends every sign-in session of the account except the one the report came from. It can't end only the lost device's: nothing ties a session to a device key.
  - A request without the flag (app versions before 1.5.0, or an API from before the option) deactivates the key and signs nobody out.
  - A signed-out device can call the API for about a minute more, then returns to the welcome screen. It keeps the DEKs it holds; signed out, it can't fetch anything to open with them.
  - If the API can't end every session it leaves the key active and answers 503; some sessions may already be ended. The screen says the device hasn't been reported yet (`reportLostErrorMessage`).
  - The screen sends the report once and never retries it by itself. A report that went through with its answer lost is refused as already reported (409) on the next try; the screen says so and refreshes the list (`isAlreadyReportedLost`).
  - Recovery keys have no Report Lost button: the API deactivates device keys only.
- **Signing in again after a session was ended from outside** needs `NativeSessionCleanup` (mounted in `app/_layout.tsx`; logic in `lib/nativeClerkSession.ts`).
  - @clerk/expo 3.1.5 runs a native Clerk SDK that keeps the ended session. Finishing the next sign-in mounts the root layout again, and Clerk's provider then makes the native SDK's session the active one. That session is gone, so the new sign-in is cleared; a second try says "You're already signed in". Restarting the app fixes it.
  - The component signs the native SDK out of the session the app just lost, one second after the app finds itself signed out. It leaves any other session alone, a session waiting on a Clerk task (pending) counts as signed in, and it checks once more that the app is still signed out before it acts.
  - It only clears a session the app held in this run (remembered in `lib/nativeClerkSession.ts`, outside the component, so a remount of the root layout doesn't lose it). A stale native session left from an earlier run, with the app already signed out, is not cleared: the first sign-in then needs the restart.
  - The native sign-out asks the server to end a session that has already ended. clerk-android 1.0.9 swallows the refusal and forgets the session. clerk-ios 1.0.0 passes it on and reloads its sessions (read from its source, not run); the component notes that at info level, not as an error.
  - Seen on Android in December 2026; iOS was not checked. App versions before 1.5.0 don't have the component, so a device on one of them needs the restart.

### SecureStore Key Names

| Key                               | Contents                                                                  |
| --------------------------------- | ------------------------------------------------------------------------- |
| `e2ee_private_key`                | RSA-OAEP-2048 private key (PKCS8 DER, base64)                             |
| `e2ee_public_key`                 | RSA-OAEP-2048 public key (SPKI DER, base64)                               |
| `e2ee_plan_dek_<userId>_<planId>` | One plan's AES-256-GCM DEK (32 bytes raw, base64)                         |
| `e2ee_plan_dek_index`             | JSON list of plan ids with a stored DEK (used to clear them)              |
| `e2ee_dek`                        | Pre-1.5.0 single DEK. Read-only now; adopted for the oldest plan          |
| `e2ee_legacy_dek_plan`            | The plan `e2ee_dek` was matched to, or `retired` when no plan may take it |
| `e2ee_key_version`                | Server-assigned version string                                            |
| `e2ee_key_id`                     | Optional key ID                                                           |

All names except `e2ee_plan_dek_*` are suffixed with `_<userId>`.

### Memory Management

- DEK is imported as a `CryptoKey` object and held in memory for fast encryption/decryption
- **On app background:** DEK is cleared from memory (`AppState` listener in `CryptoProvider`)
- **On app foreground:** the open plan's DEK is reloaded from SecureStore and re-imported
- Private key is only read from SecureStore when needed (DEK unwrapping)

---

## T4. Text Encryption

### What Gets Encrypted

For entries, wishes, and messages, only sensitive fields are encrypted:

| Encrypted                            | Not Encrypted (structural)             |
| ------------------------------------ | -------------------------------------- |
| `title`                              | `id`, `planId`                         |
| `notes`                              | `taskKey`, `sortOrder`                 |
| `metadata` (all user-entered values) | `completionStatus`                     |
|                                      | `createdAt`, `updatedAt`               |
|                                      | `metadataSchema` (display labels only) |

### Encrypted Payload Format

```typescript
interface EncryptedPayload {
  ct: string; // Base64-encoded ciphertext (includes GCM auth tag)
  iv: string; // Base64-encoded 12-byte IV
  v: 1; // Version identifier for future algorithm changes
}
```

### Encryption Process

1. Collect sensitive fields into a plaintext JSON object: `{ title, notes, metadata }`
2. Serialize to JSON string, encode as UTF-8
3. Generate random 12-byte IV
4. Encrypt with AES-256-GCM using the DEK
5. Return `EncryptedPayload` with base64-encoded ciphertext and IV

### Server-Side Storage

The server stores encrypted metadata as:

```typescript
{
  encrypted: EncryptedPayload,
  isEncrypted: true
}
```

The `isEncrypted` flag allows the client to distinguish between pre-E2EE plaintext entries and encrypted entries, enabling graceful migration.

**Code locations:**

- `lib/crypto/aes.ts` — low-level AES-256-GCM encrypt/decrypt
- `lib/crypto/entryEncryption.ts` — entry/wish-specific encryption helpers (`encryptForCreate`, `encryptForUpdate`, `decryptSensitiveFields`, `decryptIfEncrypted` for writing server responses into decrypted caches)

---

## T5. File Encryption

### File Format on R2

```
[12-byte IV header][AES-256-GCM ciphertext + auth tag]
```

The IV is binary-prepended to the file (not stored in metadata). This keeps the encrypted file self-contained.

### Upload Flow (`hooks/useFileUpload.ts`)

1. Read file from device as `Blob` → `ArrayBuffer`
2. If crypto is ready: encrypt with `encryptFileForUpload(data, dekCryptoKey)`
3. Call `filesService.initUpload()` — returns presigned R2 URL and file ID
4. Upload encrypted bytes to presigned URL via `XMLHttpRequest` (with progress tracking)
5. Call `filesService.completeUpload()` to finalize
6. File metadata includes `isEncrypted: true`

**Video thumbnails** are encrypted and uploaded separately, linked to the parent video via `parentFileId` and `role: "thumbnail"`.

### Download & Decryption Flow (`hooks/useEncryptedFileView.ts`)

1. Fetch encrypted file from R2 via presigned URL
2. If presigned URL has expired, fetch a fresh one via the API
3. Decrypt with `decryptDownloadedFile(data, dekCryptoKey)`:
   - Extract first 12 bytes as IV
   - Decrypt remainder with AES-256-GCM
4. If decryption fails, fall back to raw data (handles pre-migration unencrypted files)
5. Write decrypted data to cache directory as a local `file://` URI
6. Clean up cached file on component unmount or app background

### Sharing Encrypted Files

When sharing files via the iOS share sheet, encrypted files are downloaded, decrypted in memory, written to a cache file, and shared from the local cache. The share sheet receives decrypted data.

**Code locations:**

- `lib/crypto/fileEncryption.ts` — `encryptFileForUpload`, `decryptDownloadedFile`
- `hooks/useFileUpload.ts` — upload orchestration with encryption
- `hooks/useEncryptedFileView.ts` — download/decrypt/cache for viewing

---

## T6. Key Backup & Account Recovery

> **Several plans (1.5.0+):** each flow below runs once per owned plan. Escrow is turned on or off for each plan separately. See "Several Plans per Account" in T3 for what each backup covers and how recovery treats the device key.

### Option A — Legacy Made Escrow (Optional Opt-In)

**Implementation:** The device encrypts the plan's DEK with the escrow RSA public key (RSA-OAEP, SHA-256; the public half of an asymmetric AWS KMS key, fetched from `GET /encryption/escrow/public-key`) and uploads only that ciphertext to `POST /encryption/escrow` (`escrowPlanKeys` in `lib/crypto/planEscrow.ts`). The plaintext DEK is not sent at enrollment. The backend trial-decrypts the ciphertext via KMS to confirm it can be recovered, discards the result, and stores the ciphertext in Neon. On recovery, the backend decrypts the DEK via KMS and returns the plaintext DEK over TLS to the new device.

**Recovery flow (`CryptoProvider.recoverFromEscrow()`):**

1. Generate a new RSA-OAEP key pair on the new device
2. Call `POST /encryption/recovery` with the new public key
3. Server decrypts DEK via KMS, returns plaintext DEK over TLS
4. Import DEK as CryptoKey
5. Store new private key, public key, and DEK in SecureStore
6. Register new public key on server
7. Store wrapped DEK copy (device type) for new key

> **Bug fix (v2.1):** The original `recoverFromEscrow()` stored the private key but not the public key in SecureStore. This was fixed by adding `await storePublicKey(keyPair.publicKey)` after the private key store. Without this fix, subsequent operations that needed the public key from SecureStore would fail.

**Recovery UI:** `app/settings/recover-escrow.tsx` — a simple screen that calls `recoverFromEscrow()` then `completeRecovery()` on success, with error handling for cases where escrow was never enabled.

**What the app tells the user at opt-in** (there is no separate disclosure text):

- Key backup overview (`app/settings/key-backup.tsx`), on the card that leads to the setting: _"Legacy Made safeguards a backup of your key so we can help restore access if you lose your device."_
- Account with one owned plan (`app/settings/key-backup-escrow.tsx`): _"Legacy Made can securely store a protected recovery backup."_ and, on the "Turn On Recovery" card, _"Legacy Made stores a protected recovery backup used only if you request help restoring your account."_
- Account with several owned plans (same screen): _"Legacy Made can securely store a protected recovery backup for each plan. Choose the plans you’d like it for."_
- A plan's page, beside its switch: _"Legacy Made can store a protected recovery backup for this plan, used only if you request help restoring access."_
- Under both layouts of the recovery screen: _"Your recovery backup is only used if you request help restoring your account. Legacy Made will never access your information without your permission."_

**UI:** `app/settings/key-backup-escrow.tsx`, and the same switch on each owned plan's page (`components/plans/PlanRecoverySwitch.tsx`)

### Option B — Recovery Document (BIP-39 Mnemonic + PDF)

> **Design rationale:** See `docs/e2ee-recovery-document-plan.md` for the full design spec, threat model, and UX decisions.

**Implementation:** A 12-word BIP-39 mnemonic is generated on-device and rendered as a branded PDF with an embedded QR code. The mnemonic derives a wrapping key that encrypts the DEK; the encrypted DEK blob is stored on the server. The mnemonic itself never leaves the device.

**Library:** `@scure/bip39` (audited, lightweight, no native dependencies). This replaced an earlier custom 24-word implementation (`lib/crypto/bip39.ts`, now removed) which was fundamentally broken — it SHA-256 hashed the private key to derive entropy, making the words a one-way transformation that could not recover the key.

**Backup flow (`app/settings/key-backup-phrase.tsx`):**

1. Generate 16 bytes of cryptographic random entropy (`crypto.getRandomValues`)
2. Convert to 12-word mnemonic via `entropyToMnemonic(entropy, wordlist)`
3. Derive wrapping key: PBKDF2(entropy, fixed salt `"legacy-made-recovery-document-v1"`, 100,000 iterations, SHA-256) → 256-bit AES key
4. Export current DEK as raw bytes
5. Encrypt DEK with derived wrapping key (AES-256-GCM, random 12-byte IV)
6. Store encrypted blob on server via `keys.storeDek()` with `dekType: "recovery"` and the device's current `keyVersion`
7. Generate branded PDF via `expo-print`:
   - HTML template with Legacy Made branding
   - QR code (SVG, ECC-H) encoding the 12 words (generated via `qrcode` npm package)
   - 3×4 numbered word grid
   - Recovery instructions and generated date
8. Share/save via `expo-sharing`

**Recovery flow (`app/settings/recover-document.tsx`):**

1. User provides 12 words via QR scan (`expo-camera` CameraView) or manual entry (12 text inputs in 3×4 grid, with paste support for all words at once)
2. Validate mnemonic via `validateMnemonic()` from `@scure/bip39`
3. Convert words back to entropy via `mnemonicToEntropy()`
4. Derive same wrapping key from entropy (identical PBKDF2 parameters)
5. Fetch DEK records from server, find the mnemonic backup (identified by `dekType === "recovery"`)
6. Decrypt DEK blob with wrapping key
7. Generate fresh device key pair, register public key on server
8. Store wrapped DEK copy for new key version
9. Clear recovery state

**Why no PIN on the document:** Recovery requires both the mnemonic and Clerk authentication (email OTP). The document alone cannot access data. Adding a PIN would introduce a new failure mode (forgotten PIN) without meaningful security improvement — the Clerk account is already the authentication gate. See `docs/e2ee-recovery-document-plan.md` for the full threat model.

**Server-side convention:** Mnemonic backup DEK records use `dekType: "recovery"` to distinguish them from device-specific wrapped DEK copies. The `keyVersion` field identifies which device created the backup. Four `dekType` values exist: `"device"` (per-device wrapped DEK), `"contact"` (shared with trusted contacts), `"recovery"` (mnemonic-wrapped DEK), and `"escrow"` (KMS-managed backup).

### Backup Status Tracking

Backup status is tracked per-method using `AsyncStorage` flags and server-side DEK record checks:

| Method                | Tracking Mechanism                                                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Escrow**            | Server-side: checks DEK records for `dekType: "escrow"` via `keys.listDeks()`, one status per owned plan                                           |
| **Recovery document** | Server-side: checks DEK records for `dekType: "recovery"` via `keys.listDeks(planId)`, with `AsyncStorage` flag `e2ee_backup_document` as fallback |

The backup hub screen (`app/settings/key-backup.tsx`) displays the status of each backup method. Status is loaded on crypto initialization and refreshed when the backup screens are visited.

---

## T7. Multi-Device Linking

Each device has its own unique RSA key pair. A plan's DEK is the same across all devices — it is wrapped separately for each device's public key. An account with several plans has one DEK per plan, and linking a device transfers all of them.

### Path A — Escrow Enabled

If the user has opted into Legacy Made recovery, the new device authenticates via Clerk, and the DEK is recovered via the KMS escrow mechanism (see T6, Option A). No user action required beyond standard authentication.

### Path B — Session Code Transfer (No Escrow)

**New device (receiver):**

1. Find the owned plans this device can't unlock yet (none left: finish)
2. Get the device key ready: reuse this device's key pair when the server still lists it as active, otherwise generate a new RSA-OAEP pair and store the private key in SecureStore
3. Register the public key on the server if it is new → receive `keyVersion`
4. Note the `device` copies the server already holds for this key
5. Create device-link session → receive `sessionCode`
6. Deposit identity (`userId` + `keyVersion`) into session
7. Display `sessionCode` to user
8. Poll `GET /encryption/deks` every 3 seconds for `device` copies of the locked plans wrapped for this key

**Existing device (sender):**

1. Resolve the DEK of every owned plan this device can unlock (at least one is needed)
2. User enters `sessionCode`; claim session → receive new device's `userId` + `keyVersion`
3. Look up the new device's public key among **this account's own** active device keys (`GET /encryption/keys/me`). A code from another account finds no key, so plan keys are only ever linked to the user's own devices
4. Wrap each plan's DEK with the new device's public key via `wrapDEK()` and store it with `dekType: "device"`
5. Re-wrap the DEKs of plans shared with this user (`dekType: "contact"`) for the new device
6. Tell the user which owned plans were left out (locked on this device) or couldn't be saved

**New device (completion):**

1. Polling sees new or changed copies. It finishes when every locked plan has one, or when some have arrived and no more come for two polls (a sender on an app version before 1.5.0 sends one plan only)
2. Unwrap each DEK with the local private key, check it against the plan's encrypted items, and store it under its plan. A key that opens none of the plan's items is not kept; a plan whose items can't be read right now is left locked and its copy is checked when the plan is next opened
3. If the plan that was open is still locked, open one that isn't, and tell the user which plans are still locked
4. E2EE is now active on the new device

**Session lifetime:** 5 minutes. No key material passes through the server — only wrapped (encrypted) DEK copies.

**What the code does and doesn't prove:**

- The code ties the existing device to a session of the same account and to a key version. It doesn't carry the new device's public key, so the existing device wraps for whatever key the server lists at that version.
- The server never gives a deleted key's version to another key, so a key can't be swapped in at the version the code names. If the new device's key is deleted mid-link, the existing device finds no key and links nothing.
- The new device keeps a copy that appears at its key version only after the check against the plan's items, which has the limits listed under "What the check doesn't cover".
- Both gaps close when devices confirm each other (the code or QR carries a fingerprint of the new device's public key; copies are signed by the sending device). That is not built.

**Recovery context integration:** When navigated from the recovery prompt screen with `?mode=receive`, the device-linking screen defaults to receive mode, hiding the send option. On successful DEK transfer, `completeRecovery()` is called automatically to clear the recovery state and transition the user into the app.

- **When receiving starts.** Receiving registers a key for the device, so the screen doesn't start it just because it was opened with `?mode=receive`. It starts by itself only when the recovery screen's "Link from Another Device" was tapped no more than 5 seconds before the linking screen opened (`requestLinkReceiveStart`, used up by the first screen that reads it, and no good after `LINK_RECEIVE_START_WINDOW_MS`). The 5 seconds are measured when the screen opens; the start itself then waits for the account's plans to load, however long that takes. Any other way in, such as a link from outside the app, shows the "Generate Session Code" button. When the plan list failed to load, a tap on the button says so and loads it again.
- **What the new device tells the person afterward.**
  - Plans still locked: named, so the person knows what didn't arrive.
  - Plans whose key arrived but whose items couldn't be read to check it: named separately; each unlocks when it is opened.
  - When the account has plans shared with it: a note that a shared plan may stay locked on this device until it is shared again. The sending device can only pass on copies the account owns, so a contact's new device gets no key for a plan someone shared with them (a tracked follow-up that needs the API).

**API endpoints:**

- `POST /encryption/device-link/session` — create session
- `POST /encryption/device-link/deposit` — deposit identity
- `POST /encryption/device-link/claim` — claim session

**UI:** `app/settings/device-linking.tsx`

---

## T8. Trusted Contact DEK Sharing

### Sharing Flow (`hooks/useShareDEK.ts`)

When a plan owner accepts a trusted contact:

1. Fetch **all** of the recipient's public keys (one per device) via `GET /encryption/keys/{userId}`
2. For each public key: wrap the plan DEK with `wrapDEK(rawDEK, publicKey)`
3. Store each wrapped copy on server via `POST /encryption/deks` with `dekType: "contact"`

The contact's device(s) retrieve their wrapped DEK copy, unwrap with their local private key, and can then decrypt all plan content.

### DEK Retrieval for Shared Plans

`CryptoProvider.getSharedPlanDEK(planId, ownerId)`:

1. Fetch all DEK copies where current user is recipient
2. Find the copy matching the local `keyVersion`
3. Fall back to first available DEK if no version match
4. Unwrap with local private key
5. Cache the resulting `CryptoKey` per `planId` (in-memory, cleared on background)

### Access Revocation

`useRevokeDEK()` calls `DELETE /encryption/deks/{recipientId}?planId=X`. The server deletes all wrapped DEK copies for that recipient. DEK rotation on revocation is intentionally deferred as disproportionate to the risk.

---

## T9. Data Migration (Pre-E2EE to E2EE)

For users who existed before E2EE was enabled, a client-side migration encrypts their existing plaintext data.

**Process (`hooks/useMigration.ts`):**

1. Fetch all entries and wishes for the plan
2. Filter to unencrypted items (`isEncrypted !== true`)
3. For each unencrypted item:
   - Extract plaintext title, notes, metadata
   - Encrypt with `encryptForUpdate()`
   - PATCH entry/wish with encrypted metadata + `isEncrypted: true`
4. Track progress (total, migrated, failed counts)
5. Crash-resilient: already-encrypted items are skipped on restart

**Graceful degradation:** Throughout the app, decryption code handles both encrypted and plaintext data. If decryption fails, raw data is used as a fallback (logged as a warning).

---

## T10. Access Control — Layered Approach

Security is enforced at multiple independent layers. Bypassing one does not compromise the others.

| Layer                     | Description                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Layer 1 — Clerk Auth**  | All API requests require a valid Clerk JWT. No unauthenticated access to any endpoint.                                                                       |
| **Layer 2 — RLS in Neon** | PostgreSQL Row Level Security restricts database reads to rows the authenticated user owns or has been granted access to.                                    |
| **Layer 3 — Signed URLs** | R2 media is never publicly accessible. All reads require a time-limited presigned URL generated by the NestJS API after auth checks pass.                    |
| **Layer 4 — E2EE**        | Even if all prior layers were bypassed, all content is encrypted. Without the DEK, ciphertext is useless.                                                    |
| **Layer 5 — KMS**         | The recovery private key is held in AWS KMS hardware. It cannot be extracted — only used via authenticated API calls, all of which are logged to CloudTrail. |

---

## T11. API Endpoints

### Key Management

| Method   | Endpoint                        | Description                                                         |
| -------- | ------------------------------- | ------------------------------------------------------------------- |
| `POST`   | `/encryption/setup`             | First-time setup: register key + store owner DEK + enable plan E2EE |
| `POST`   | `/encryption/keys`              | Register additional device key                                      |
| `GET`    | `/encryption/keys/me`           | List current user's keys                                            |
| `GET`    | `/encryption/keys/{userId}`     | Get another user's public keys (for sharing)                        |
| `DELETE` | `/encryption/keys/{keyVersion}` | Delete a key                                                        |

### DEK Management

| Method   | Endpoint                                   | Description                           |
| -------- | ------------------------------------------ | ------------------------------------- |
| `POST`   | `/encryption/deks`                         | Store a wrapped DEK copy              |
| `GET`    | `/encryption/deks/mine/{ownerId}?planId=X` | Get DEK copies for current user       |
| `DELETE` | `/encryption/deks/{recipientId}?planId=X`  | Revoke access (delete wrapped copies) |

### Device Linking

| Method | Endpoint                          | Description                        |
| ------ | --------------------------------- | ---------------------------------- |
| `POST` | `/encryption/device-link/session` | Create a time-limited session      |
| `POST` | `/encryption/device-link/deposit` | Deposit identity into session      |
| `POST` | `/encryption/device-link/claim`   | Claim session from existing device |

### Escrow & Recovery

| Method | Endpoint               | Description                 |
| ------ | ---------------------- | --------------------------- |
| `POST` | `/encryption/escrow`   | Enable KMS escrow for DEK   |
| `POST` | `/encryption/recovery` | Recover DEK from KMS escrow |

### Plan E2EE Status

| Method | Endpoint                            | Description            |
| ------ | ----------------------------------- | ---------------------- |
| `POST` | `/encryption/plans/{planId}/enable` | Enable E2EE for a plan |
| `GET`  | `/encryption/plans/{planId}/status` | Check E2EE status      |

---

## T12. AWS KMS Configuration

| Setting            | Value                                                                 |
| ------------------ | --------------------------------------------------------------------- |
| **Key type**       | Symmetric AES-256 CMK                                                 |
| **Region**         | Co-located with primary infrastructure                                |
| **Access control** | IAM role scoped to the NestJS API only — principle of least privilege |
| **Key rotation**   | Automatic annual rotation enabled                                     |
| **Audit logging**  | All KMS operations logged to AWS CloudTrail                           |
| **Cost**           | ~$1/month per key + $0.03 per 10,000 API calls                        |

Required IAM permissions for the NestJS API role:

```json
{
  "Effect": "Allow",
  "Action": ["kms:Encrypt", "kms:Decrypt", "kms:DescribeKey"],
  "Resource": "arn:aws:kms:REGION:ACCOUNT_ID:key/RECOVERY_KEY_ID"
}
```

The recovery key never exists in application code, environment variables, or the Neon database. All encrypt/decrypt operations are API calls to KMS — the key material stays in AWS hardware.

---

## T13. Key Source Files

### Core Crypto Library

| File                            | Role                                                                                                                              |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `lib/crypto/CryptoProvider.tsx` | Central orchestration: initialization, recovery detection, memory management, encrypt/decrypt, backup status                      |
| `lib/crypto/aes.ts`             | Low-level AES-256-GCM encrypt/decrypt, IV generation, base64 utilities                                                            |
| `lib/crypto/keys.ts`            | RSA key pair generation, DEK generation, key wrapping/unwrapping, key import/export, SecureStore operations                       |
| `lib/crypto/planKeys.ts`        | Per-plan DEKs: resolving a plan's DEK on a device, making DEKs for new plans, plan encryption setup, device key reuse in recovery |
| `lib/crypto/entryEncryption.ts` | Entry/wish-specific encryption: `encryptForCreate`, `encryptForUpdate`, `decryptSensitiveFields`, `decryptIfEncrypted`            |
| `lib/crypto/fileEncryption.ts`  | File encryption with IV header: `encryptFileForUpload`, `decryptDownloadedFile`                                                   |

### Hooks

| File                            | Role                                                     |
| ------------------------------- | -------------------------------------------------------- |
| `hooks/useFileUpload.ts`        | File upload orchestration with encryption                |
| `hooks/useEncryptedFileView.ts` | File download, decryption, and local caching for viewing |
| `hooks/useShareDEK.ts`          | DEK sharing for trusted contacts                         |
| `hooks/useMigration.ts`         | Client-side migration of pre-E2EE plaintext data         |

### API Layer

| File          | Role                                                                                                       |
| ------------- | ---------------------------------------------------------------------------------------------------------- |
| `api/keys.ts` | API client for all encryption endpoints (key management, DEK storage, escrow, device linking, plan status) |

### Backup & Recovery UI

| File                                      | Role                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------ |
| `app/settings/key-backup.tsx`             | Backup hub — shows all backup options with status indicators             |
| `app/settings/key-backup-escrow.tsx`      | Escrow opt-in UI: one on/off, or one switch per plan with several plans  |
| `components/plans/PlanRecoverySwitch.tsx` | One plan's escrow switch, shared by the screen above and the plan's page |
| `app/settings/key-backup-phrase.tsx`      | Recovery document generation — 12-word mnemonic, PDF with QR code        |
| `app/settings/recovery.tsx`               | Recovery prompt — full-screen interception when `needsRecovery` is true  |
| `app/settings/recover-escrow.tsx`         | Escrow recovery UI — calls `recoverFromEscrow()` + `completeRecovery()`  |
| `app/settings/recover-document.tsx`       | Recovery document restore — QR scan + manual 12-word entry               |
| `app/settings/device-linking.tsx`         | Multi-device linking UI (supports `?mode=receive` from recovery context) |

### Removed Files

| File                  | Reason                                                                                                                              |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `lib/crypto/bip39.ts` | Replaced by `@scure/bip39`. The custom implementation SHA-256 hashed the private key to derive entropy, making recovery impossible. |

---

---

# PART THREE — Design Decisions & Divergences

---

## D1. Divergences from Original Strategy (v1.0)

The original strategy document (v1.0) was written as a pre-implementation plan. The following decisions were made during implementation:

### RSA-OAEP-2048 chosen over P-256 ECDH

The original spec recommended P-256 ECDH for mobile performance. The implementation uses **RSA-OAEP-2048** for DEK wrapping. RSA-OAEP provides direct encryption of the DEK without requiring a shared-secret derivation step (ECDH → HKDF → AES-KW). This simplifies the key exchange flow: wrap the DEK directly with the recipient's public key.

### Device-linking uses session codes, not QR codes

The original spec described QR code scanning for device-to-device key transfer with a 60-second window. The implementation uses a **typed session code** approach with server-side sessions (~10-minute lifetime). The new device generates its own key pair and registers it; the existing device wraps the DEK for the new device's public key. This avoids the complexity of QR code rendering/scanning and the need to transfer private keys between devices — private keys never leave the device they were created on.

### No private key transfer between devices

The original spec described transferring the private key from an existing device to a new one. The implementation takes a fundamentally different approach: **each device generates its own unique key pair.** The shared DEK is wrapped separately for each device. This is more secure (private keys never transit) and more aligned with the principle that key material should not leave secure storage.

### Recovery document replaces broken BIP-39 implementation

The original BIP-39 implementation (`lib/crypto/bip39.ts`) used a 24-word mnemonic generated by SHA-256 hashing the private key to derive entropy. This was a **fundamental design flaw**: SHA-256 is a one-way function, so the mnemonic could not be used to recover the private key. The words were effectively a readable fingerprint of the key, not a backup.

The replacement uses `@scure/bip39` (audited library) with a fundamentally different approach:

- **12 words** (not 24) — 128 bits of fresh random entropy, sufficient for the wrapping key use case
- Entropy is generated independently (not derived from the private key)
- Entropy derives a **wrapping key** via PBKDF2, which encrypts the DEK
- The encrypted DEK blob is stored server-side (with `dekType: "recovery"`)
- Recovery reconstructs the wrapping key from the mnemonic and decrypts the DEK from the server
- No PIN required — Clerk authentication is the access gate (see `docs/e2ee-recovery-document-plan.md` for threat model)

The recovery document is generated as a branded PDF with an embedded QR code, entirely on-device via `expo-print`. The mnemonic never leaves the device.

### Escrow recovery returns the plaintext DEK over TLS

The original spec described encrypting the DEK with a KMS public key client-side, and enrollment does that: the device encrypts the DEK with the escrow RSA public key (RSA-OAEP, SHA-256) and uploads only the ciphertext (`hooks/queries/useKeyBackupMutations.ts`, `lib/crypto/planEscrow.ts`). The plaintext DEK is not sent to the backend at enrollment. The DEK is still briefly visible to the server process at two points: at enrollment the backend trial-decrypts the ciphertext via KMS to confirm it can be recovered, then discards the result; and on recovery it decrypts the DEK via KMS and returns the **plaintext DEK over TLS** to the new device (`dekPlaintext` in the `POST /encryption/recovery` response), which is not wrapped for the new device's public key. TLS protects it in transit and KMS protects the stored copy.

---

## D2. Deliberately Deferred

| Item                                       | Status         | Notes                                                                                                                                                                       |
| ------------------------------------------ | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **SOC 2 Certification**                    | Deferred       | Until product matures and enterprise/B2B expansion is prioritized.                                                                                                          |
| **Password Storage**                       | Not supported  | Users guided to store location/hint only.                                                                                                                                   |
| **Access Upon Passing**                    | Future feature | Architecture supports it via escrow. Requires product and policy decisions.                                                                                                 |
| **DEK Rotation on Revoke**                 | Deferred       | Server-side revocation is sufficient. Rotation would add significant complexity for marginal security gain.                                                                 |
| **Video DRM**                              | Not applicable | MP4 in R2 with E2EE is the storage model.                                                                                                                                   |
| **Recovery Document Regeneration Warning** | Partial        | Regeneration creates a new encrypted blob but does not invalidate old server-side blobs. Multiple mnemonic backups can coexist (all with `dekType: "recovery"`).            |
| **Onboarding Recovery Prompt**             | Deferred       | Post-E2EE-init prompt to generate a recovery document is specified in `docs/e2ee-recovery-document-plan.md` but not yet implemented. Users access backup via Settings menu. |
| **PIN/Passphrase on Recovery Document**    | Not planned    | Deliberately excluded. See threat model in `docs/e2ee-recovery-document-plan.md`. Clerk auth is the access gate.                                                            |

---

## D3. Completed Items (Previously Deferred)

| Item                             | Completed In | Notes                                                                                                                      |
| -------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------- |
| **Recovery Document UI**         | v2.1         | Full generation (PDF + QR) and recovery (QR scan + manual entry) flows. Replaced broken custom BIP-39 implementation.      |
| **Recovery Detection**           | v2.1         | `CryptoProvider` checks `getPlanE2EEStatus()` before generating new keys. Full-screen recovery prompt for returning users. |
| **Escrow Recovery UI**           | v2.1         | Dedicated recovery screen for restoring from Legacy Made account backup.                                                   |
| **Menu Security Section**        | v2.1         | "Key Backup" and "Link Device" accessible from side menu under SECURITY section.                                           |
| **Backup Status Tracking**       | v2.1         | Per-method status tracking via AsyncStorage flags + server-side DEK record checks.                                         |
| **Device Linking from Recovery** | v2.1         | Device linking supports `?mode=receive` from recovery prompt, auto-clears recovery state on success.                       |

---

_Legacy Made Security & Encryption Strategy · Internal Reference · v2.1 · Confidential_
