/**
 * Key Management
 *
 * Handles RSA-OAEP-2048 key pair generation, AES-256-GCM DEK generation,
 * key import/export, SecureStore persistence, and DEK wrapping/unwrapping.
 */

import * as SecureStore from "expo-secure-store";
import type { CryptoKey as QCCryptoKey } from "react-native-quick-crypto";
import QuickCrypto from "react-native-quick-crypto";

import { base64ToUint8, uint8ToBase64 } from "./aes";
import { fromQC, toQC } from "./utils";

const subtle = QuickCrypto.subtle;

// SecureStore key prefixes (scoped per user to prevent cross-account key leakage)
//
// ⚠️  FROZEN — These alias strings are persisted in the iOS Keychain / Android
// Keystore. Changing a value will orphan existing user keys on every device that
// has already stored them, silently locking users out of their encrypted data.
//
// If you need a new alias, add a *versioned* constant (e.g. PRIVATE_KEY_PREFIX_V2)
// and write a migration that copies the value from the old alias to the new one
// before deleting the old entry. See the stability test in keys.test.ts for a
// CI guard against accidental renames.
export const PRIVATE_KEY_PREFIX = "e2ee_private_key";
export const PUBLIC_KEY_PREFIX = "e2ee_public_key";
export const DEK_PREFIX = "e2ee_dek";
export const KEY_ID_PREFIX = "e2ee_key_id";
export const KEY_VERSION_PREFIX = "e2ee_key_version";
// Per-plan DEKs (multi-plan, 1.5.0+). DEK_PREFIX above held the account's
// single plan key before that and is now read-only (see getLegacyDEK).
export const PLAN_DEK_PREFIX = "e2ee_plan_dek";
export const PLAN_DEK_INDEX_PREFIX = "e2ee_plan_dek_index";
// Which plan the pre-multi-plan DEK (DEK_PREFIX) belongs to, once known.
export const LEGACY_DEK_PLAN_PREFIX = "e2ee_legacy_dek_plan";

/** Build a user-scoped SecureStore key */
function scopedKey(prefix: string, userId: string): string {
  return `${prefix}_${userId}`;
}

/** Build the SecureStore key for one plan's DEK */
function planDEKKey(userId: string, planId: string): string {
  return `${PLAN_DEK_PREFIX}_${userId}_${planId}`;
}

// ============================================================================
// Key Generation
// ============================================================================

/**
 * Generate an RSA-OAEP-2048 key pair for DEK wrapping.
 */
export async function generateKeyPair(): Promise<CryptoKeyPair> {
  const pair = await subtle.generateKey(
    {
      name: "RSA-OAEP",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["encrypt", "decrypt"],
  );
  // quick-crypto returns CryptoKeyPair; cast to standard types
  const kp = pair as { privateKey: QCCryptoKey; publicKey: QCCryptoKey };
  return {
    privateKey: fromQC(kp.privateKey),
    publicKey: fromQC(kp.publicKey),
  };
}

/**
 * Generate an AES-256-GCM Data Encryption Key (DEK).
 */
export async function generateDEK(): Promise<CryptoKey> {
  const key = await subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
    "encrypt",
    "decrypt",
  ]);
  return fromQC(key as QCCryptoKey);
}

// ============================================================================
// Key Export/Import
// ============================================================================

/**
 * Export private key to base64-encoded PKCS8 DER.
 * RSA-2048 PKCS8 DER ~ 1218 bytes -> base64 ~ 1624 chars (within SecureStore 2048 limit).
 */
export async function exportPrivateKey(key: CryptoKey): Promise<string> {
  const exported = await subtle.exportKey("pkcs8", toQC(key));
  return uint8ToBase64(new Uint8Array(exported as ArrayBuffer));
}

/**
 * Import a private key from base64-encoded PKCS8 DER.
 */
export async function importPrivateKey(b64: string): Promise<CryptoKey> {
  const keyData = base64ToUint8(b64);
  const key = await subtle.importKey(
    "pkcs8",
    keyData.buffer,
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["decrypt"],
  );
  return fromQC(key);
}

/**
 * Export public key to base64-encoded SPKI DER.
 */
export async function exportPublicKey(key: CryptoKey): Promise<string> {
  const exported = await subtle.exportKey("spki", toQC(key));
  return uint8ToBase64(new Uint8Array(exported as ArrayBuffer));
}

/**
 * Import a public key from base64-encoded SPKI DER.
 */
export async function importPublicKey(b64: string): Promise<CryptoKey> {
  const keyData = base64ToUint8(b64);
  const key = await subtle.importKey(
    "spki",
    keyData.buffer,
    { name: "RSA-OAEP", hash: "SHA-256" },
    true,
    ["encrypt"],
  );
  return fromQC(key);
}

/**
 * Export DEK to base64-encoded raw bytes (44 chars for 32-byte key).
 */
export async function exportDEK(key: CryptoKey): Promise<string> {
  const exported = await subtle.exportKey("raw", toQC(key));
  const raw = new Uint8Array(exported as ArrayBuffer);
  const b64 = uint8ToBase64(raw);
  // Zero the raw DEK bytes after base64 conversion
  raw.fill(0);
  return b64;
}

/**
 * Import DEK from base64-encoded raw bytes.
 */
export async function importDEK(b64: string): Promise<CryptoKey> {
  const keyData = base64ToUint8(b64);
  const key = await subtle.importKey(
    "raw",
    keyData.buffer,
    { name: "AES-GCM" },
    true,
    ["encrypt", "decrypt"],
  );
  return fromQC(key);
}

// ============================================================================
// SecureStore Persistence
// ============================================================================

/**
 * Store private key in SecureStore.
 */
export async function storePrivateKey(
  key: CryptoKey,
  userId: string,
): Promise<void> {
  const b64 = await exportPrivateKey(key);
  await SecureStore.setItemAsync(scopedKey(PRIVATE_KEY_PREFIX, userId), b64, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
  });
}

/**
 * Retrieve private key from SecureStore.
 */
export async function getPrivateKey(userId: string): Promise<CryptoKey | null> {
  const b64 = await SecureStore.getItemAsync(
    scopedKey(PRIVATE_KEY_PREFIX, userId),
  );
  if (!b64) return null;
  return importPrivateKey(b64);
}

/**
 * Store public key in SecureStore (for setup retry after failed initial upload).
 */
export async function storePublicKey(
  key: CryptoKey,
  userId: string,
): Promise<void> {
  const b64 = await exportPublicKey(key);
  await SecureStore.setItemAsync(scopedKey(PUBLIC_KEY_PREFIX, userId), b64, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
  });
}

/**
 * Retrieve public key from SecureStore.
 */
export async function getPublicKey(userId: string): Promise<CryptoKey | null> {
  const b64 = await SecureStore.getItemAsync(
    scopedKey(PUBLIC_KEY_PREFIX, userId),
  );
  if (!b64) return null;
  return importPublicKey(b64);
}

/**
 * Store the account's single DEK under the pre-multi-plan alias.
 * @deprecated Plans have their own DEK now; use {@link storePlanDEK}.
 */
export async function storeDEK(key: CryptoKey, userId: string): Promise<void> {
  const b64 = await exportDEK(key);
  await SecureStore.setItemAsync(scopedKey(DEK_PREFIX, userId), b64, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
  });
}

/**
 * Read the DEK an app version before multi-plan stored for the account's one
 * plan. Only for adopting it as that plan's DEK (see resolveOwnedPlanDEK).
 */
export async function getLegacyDEK(userId: string): Promise<CryptoKey | null> {
  const b64 = await SecureStore.getItemAsync(scopedKey(DEK_PREFIX, userId));
  if (!b64) return null;
  return importDEK(b64);
}

/**
 * The plan the pre-multi-plan DEK is known to belong to.
 * @returns null until the DEK has been matched to a plan on this device
 */
export async function getLegacyDEKPlanId(
  userId: string,
): Promise<string | null> {
  return SecureStore.getItemAsync(scopedKey(LEGACY_DEK_PLAN_PREFIX, userId));
}

/**
 * Record which plan the pre-multi-plan DEK belongs to, so it can never be
 * adopted for a different plan later (for example after that plan is
 * deleted and another becomes the account's oldest).
 */
export async function setLegacyDEKPlanId(
  userId: string,
  planId: string,
): Promise<void> {
  await SecureStore.setItemAsync(
    scopedKey(LEGACY_DEK_PLAN_PREFIX, userId),
    planId,
  );
}

/**
 * Stored in place of a plan id once the pre-multi-plan DEK must never be
 * adopted on this device (see retireLegacyDEK). Plan ids are UUIDs, so it
 * matches none.
 */
const LEGACY_DEK_RETIRED = "retired";

/**
 * Make sure the pre-multi-plan DEK is never adopted for any plan on this
 * device. The DEK itself stays stored. Does nothing when the device holds
 * none.
 */
export async function retireLegacyDEK(userId: string): Promise<void> {
  if ((await getLegacyDEK(userId)) === null) return;
  await setLegacyDEKPlanId(userId, LEGACY_DEK_RETIRED);
}

/**
 * Whether the pre-multi-plan DEK was retired on this device (see
 * retireLegacyDEK), so no plan will ever take it.
 */
export async function isLegacyDEKRetired(userId: string): Promise<boolean> {
  return (await getLegacyDEKPlanId(userId)) === LEGACY_DEK_RETIRED;
}

/** Plan ids that have a DEK stored on this device (for clearing them). */
async function getPlanDEKIndex(userId: string): Promise<string[]> {
  const raw = await SecureStore.getItemAsync(
    scopedKey(PLAN_DEK_INDEX_PREFIX, userId),
  );
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    // An unreadable index only affects clearEncryptionKeys; start it over.
    return [];
  }
}

/** Index updates wait here for the one before them to finish. */
let planDEKIndexQueue: Promise<void> = Promise.resolve();

/**
 * Change the list of plans this device holds a DEK for.
 *
 * Updates run one at a time. Each reads the list and writes it back, so two
 * that overlapped (keys for several plans arriving together) could each
 * write a list missing the other's plan.
 *
 * @param change returns the new list from the current one
 */
function updatePlanDEKIndex(
  userId: string,
  change: (index: string[]) => string[],
): Promise<void> {
  const update = planDEKIndexQueue.then(async () => {
    const index = await getPlanDEKIndex(userId);
    const changed = change(index);
    if (changed === index) return;
    await SecureStore.setItemAsync(
      scopedKey(PLAN_DEK_INDEX_PREFIX, userId),
      JSON.stringify(changed),
    );
  });
  // A failed update is reported to its own caller and doesn't block later ones
  planDEKIndexQueue = update.catch(() => undefined);
  return update;
}

/**
 * Store a plan's DEK on this device.
 * @param planId the plan the DEK encrypts
 */
export async function storePlanDEK(
  key: CryptoKey,
  userId: string,
  planId: string,
): Promise<void> {
  const b64 = await exportDEK(key);
  await SecureStore.setItemAsync(planDEKKey(userId, planId), b64, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
  });

  await updatePlanDEKIndex(userId, (index) =>
    index.includes(planId) ? index : [...index, planId],
  );
}

/**
 * Read a plan's DEK from this device.
 * @returns null when this device has never stored a DEK for the plan
 */
export async function getPlanDEK(
  userId: string,
  planId: string,
): Promise<CryptoKey | null> {
  const b64 = await SecureStore.getItemAsync(planDEKKey(userId, planId));
  if (!b64) return null;
  return importDEK(b64);
}

/** Remove a plan's DEK from this device (the plan was deleted or lost). */
export async function deletePlanDEK(
  userId: string,
  planId: string,
): Promise<void> {
  await SecureStore.deleteItemAsync(planDEKKey(userId, planId));
  await updatePlanDEKIndex(userId, (index) =>
    index.includes(planId) ? index.filter((id) => id !== planId) : index,
  );
}

/**
 * Store the server-assigned key version in SecureStore.
 */
export async function storeKeyVersion(
  version: number,
  userId: string,
): Promise<void> {
  await SecureStore.setItemAsync(
    scopedKey(KEY_VERSION_PREFIX, userId),
    String(version),
  );
}

/**
 * Retrieve key version from SecureStore.
 */
export async function getKeyVersion(userId: string): Promise<number | null> {
  const val = await SecureStore.getItemAsync(
    scopedKey(KEY_VERSION_PREFIX, userId),
  );
  return val ? parseInt(val, 10) : null;
}

/**
 * Check whether this device has its own key pair. Plan DEKs are resolved
 * per plan (see resolveOwnedPlanDEK), so they aren't part of this check.
 */
export async function hasEncryptionKeys(userId: string): Promise<boolean> {
  const privateKey = await SecureStore.getItemAsync(
    scopedKey(PRIVATE_KEY_PREFIX, userId),
  );
  return privateKey !== null;
}

/**
 * Clear all encryption keys from SecureStore, including every plan's DEK.
 */
export async function clearEncryptionKeys(userId: string): Promise<void> {
  const planIds = await getPlanDEKIndex(userId);
  await Promise.all([
    SecureStore.deleteItemAsync(scopedKey(PRIVATE_KEY_PREFIX, userId)),
    SecureStore.deleteItemAsync(scopedKey(PUBLIC_KEY_PREFIX, userId)),
    SecureStore.deleteItemAsync(scopedKey(DEK_PREFIX, userId)),
    SecureStore.deleteItemAsync(scopedKey(KEY_ID_PREFIX, userId)),
    SecureStore.deleteItemAsync(scopedKey(KEY_VERSION_PREFIX, userId)),
    SecureStore.deleteItemAsync(scopedKey(PLAN_DEK_INDEX_PREFIX, userId)),
    SecureStore.deleteItemAsync(scopedKey(LEGACY_DEK_PLAN_PREFIX, userId)),
    ...planIds.map((planId) =>
      SecureStore.deleteItemAsync(planDEKKey(userId, planId)),
    ),
  ]);
}

// ============================================================================
// DEK Wrapping (RSA-OAEP) — matches security doc T5
// ============================================================================

/**
 * Wrap (encrypt) a DEK with a recipient's RSA-OAEP public key.
 * Returns base64-encoded ciphertext (~344 chars for 256-byte RSA output).
 */
export async function wrapDEK(
  dek: CryptoKey,
  recipientPublicKey: CryptoKey,
): Promise<string> {
  const rawDEK = (await subtle.exportKey("raw", toQC(dek))) as ArrayBuffer;
  const encrypted = await subtle.encrypt(
    { name: "RSA-OAEP" },
    toQC(recipientPublicKey),
    rawDEK,
  );
  // Zero the raw DEK bytes now that wrapping is complete
  new Uint8Array(rawDEK).fill(0);
  return uint8ToBase64(new Uint8Array(encrypted));
}

/**
 * Unwrap (decrypt) a DEK using the private key.
 * Returns a CryptoKey ready for AES-GCM operations.
 */
export async function unwrapDEK(
  wrappedDEK: string,
  privateKey: CryptoKey,
): Promise<CryptoKey> {
  const ciphertext = base64ToUint8(wrappedDEK);
  const rawDEK = await subtle.decrypt(
    { name: "RSA-OAEP" },
    toQC(privateKey),
    ciphertext,
  );
  const key = await subtle.importKey("raw", rawDEK, { name: "AES-GCM" }, true, [
    "encrypt",
    "decrypt",
  ]);
  return fromQC(key);
}
