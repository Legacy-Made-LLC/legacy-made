/**
 * Plan Keys
 *
 * Each plan has its own DEK. A device holds one RSA key pair, and gets a
 * plan's DEK by unwrapping the copy the server keeps for that key pair, then
 * caches it in SecureStore under the plan's id.
 *
 * App versions before multi-plan stored a single DEK per account. That copy
 * is only ever adopted for the account's oldest plan, after it is checked
 * against the plan's data where that is possible (see resolveOwnedPlanDEK).
 */

import type { EntriesService } from "@/api/entries";
import { ApiClientError } from "@/api/errors";
import type { DekRecord, KeysService, UserKeyRecord } from "@/api/keys";
import type { MessagesService } from "@/api/messages";
import type { PlanDekCopy } from "@/api/types";
import type { WishesService } from "@/api/wishes";
import { logger } from "@/lib/logger";

import { decryptString } from "./aes";
import { getDeviceLabel } from "./deviceLabel";
import { isEncryptedEntry } from "./entryEncryption";
import {
  deletePlanDEK,
  exportDEK,
  exportPublicKey,
  generateDEK,
  generateKeyPair,
  getKeyVersion,
  getLegacyDEK,
  getLegacyDEKPlanId,
  isLegacyDEKRetired,
  getPlanDEK,
  getPrivateKey,
  getPublicKey,
  importPublicKey,
  retireLegacyDEK,
  setLegacyDEKPlanId,
  storeKeyVersion,
  storePlanDEK,
  storePrivateKey,
  storePublicKey,
  unwrapDEK,
  wrapDEK,
} from "./keys";
import type { EncryptedPayload } from "./types";

/** The parts of the keys API the plan-key helpers call. */
type PlanKeysApi = Pick<KeysService, "getMyDeks" | "getMyKeys" | "storeDek">;

/**
 * The parts of the content APIs used to check a key against what a plan
 * already holds (see resolveOwnedPlanDEK).
 */
export interface PlanContentApi {
  entries: Pick<EntriesService, "listAll">;
  wishes: Pick<WishesService, "listAll">;
  messages: Pick<MessagesService, "listAll">;
}

interface ResolveOwnedPlanDEKParams {
  userId: string;
  planId: string;
  /**
   * True when this is the oldest plan the user owns. Only that plan can be
   * the one an older app version stored its single DEK for.
   */
  isOldestOwnedPlan: boolean;
  keys: PlanKeysApi;
  /** Reads the plan's data, so a key can be checked against it. */
  content: PlanContentApi;
}

/**
 * Find the server's device copy of a plan DEK that was wrapped for this
 * device's key.
 * @param keyVersion this device's key version
 */
function findDeviceCopy(
  copies: DekRecord[],
  keyVersion: number,
): DekRecord | undefined {
  return copies.find(
    (copy) => copy.dekType === "device" && copy.keyVersion === keyVersion,
  );
}

/**
 * The plan already has a DEK, and this device doesn't hold it. The device
 * needs recovery or linking; it must not make a key of its own.
 */
export class PlanKeyHeldElsewhereError extends Error {
  constructor() {
    super("This plan's key is held by another device");
    this.name = "PlanKeyHeldElsewhereError";
  }
}

/**
 * The server has deactivated this device's key (the device was removed or
 * reported lost). The device must not register a new key by itself.
 */
export class DeviceKeyRevokedError extends Error {
  constructor() {
    super("This device's key has been deactivated");
    this.name = "DeviceKeyRevokedError";
  }
}

/** True for an active device key record. */
function isActiveDeviceKey(key: UserKeyRecord): boolean {
  return key.isActive && key.keyType === "device";
}

/**
 * Get the DEK of a plan the current user owns, for use on this device.
 *
 * Anyone signed in to the account can store a copy for this device's key, so
 * before this device keeps a key it didn't already hold, the key is checked
 * against the plan's encrypted items.
 * - The check protects a device upgrading from before 1.5.0: its own key
 *   wins over a different server copy while it opens one of the items.
 * - It is not authentication. See "Several Plans per Account" in
 *   docs/e2ee-security-strategy.md for what it doesn't cover.
 *
 * @returns the DEK, or null when this device can't unlock the plan yet (it
 *   needs recovery or linking, or the plan has no DEK at all)
 * @throws when the server can't be reached, so callers can retry instead of
 *   treating the plan as locked
 */
export async function resolveOwnedPlanDEK({
  userId,
  planId,
  isOldestOwnedPlan,
  keys,
  content,
}: ResolveOwnedPlanDEKParams): Promise<CryptoKey | null> {
  // Step 1: the DEK is already on this device.
  const cached = await getPlanDEK(userId, planId);
  if (cached) return cached;

  // Step 2: the two keys this device could use.
  // - The copy the server holds for this device's key.
  // - The DEK an older app version stored (only ever the oldest plan's).
  const [privateKey, keyVersion] = await Promise.all([
    getPrivateKey(userId),
    getKeyVersion(userId),
  ]);
  const legacy = isOldestOwnedPlan
    ? await findAdoptableLegacyDEK({ userId, planId, keyVersion, keys })
    : null;
  const hasDeviceKey = privateKey !== null && keyVersion != null;
  const serverCopies: DekRecord[] =
    hasDeviceKey || legacy ? await keys.getMyDeks(planId, userId) : [];
  let serverDEK: CryptoKey | null = null;
  // True when the server holds a copy for this device's key that the device
  // can't unwrap (damaged, or wrapped for a different key).
  let ownCopyIsUnreadable = false;
  if (privateKey && keyVersion != null) {
    const deviceCopy = findDeviceCopy(serverCopies, keyVersion);
    if (deviceCopy) {
      try {
        serverDEK = await unwrapDEK(deviceCopy.encryptedDek, privateKey);
      } catch (error) {
        ownCopyIsUnreadable = true;
        logger.error(
          "E2EE: Couldn't unwrap this device's plan key copy",
          error,
        );
      }
    }
  }

  // The plan's encrypted items, read at most once.
  let encryptedItems: Promise<EncryptedPayload[]> | null = null;
  const checkAgainstPlan = (dek: CryptoKey): Promise<ContentCheck> => {
    encryptedItems ??= listEncryptedItems(planId, content);
    return encryptedItems.then((items) => checkDEKAgainstItems(dek, items));
  };

  /** Keep a DEK as this plan's on this device. */
  const keep = async (dek: CryptoKey): Promise<CryptoKey> => {
    await storePlanDEK(dek, userId, planId);
    if (isOldestOwnedPlan) await bindLegacyDEKToPlan(userId, planId);
    return dek;
  };

  // Step 3: both exist. Normally they are the same key.
  if (serverDEK && legacy) {
    if (await isSameDEK(serverDEK, legacy.dek)) return keep(serverDEK);

    // They differ. The key this device has held since before multi-plan wins
    // unless the plan's data shows the server copy is the right one.
    const legacyCheck = await checkAgainstPlan(legacy.dek);
    if (
      legacyCheck === "does-not-open" &&
      (await checkAgainstPlan(serverDEK)) === "opens"
    ) {
      return keep(serverDEK);
    }
    if (legacyCheck === "does-not-open") return null;
    logger.error(
      "E2EE: The server's key copy for this device isn't the key the device holds for the plan",
    );
    await keep(legacy.dek);
    if (legacyCheck === "opens") {
      await replaceOwnDeviceCopy({ userId, planId, dek: legacy.dek, keys });
    }
    return legacy.dek;
  }

  // Step 4: only the server copy. Not kept when the plan holds encrypted
  // items and the key opens none of them.
  if (serverDEK) {
    if ((await checkAgainstPlan(serverDEK)) === "does-not-open") {
      logger.error(
        "E2EE: The server's key copy for this device doesn't open the plan's data",
      );
      return null;
    }
    return keep(serverDEK);
  }

  // Step 5: only the older app version's DEK.
  // - Never when the plan holds encrypted items and the key opens none.
  // - When another device already has a copy (it upgraded first and put its
  //   own back), only if the key opens something the plan holds. No device
  //   uploads a copy for another, so this device has to show its key is the
  //   plan's before it uploads its own (see uploadOwnDeviceCopy). This
  //   holds whether or not the server still lists this device's key.
  // - A copy under this device's own key version doesn't count as another
  //   device's, even when the device can't read it.
  if (!legacy) return null;
  const legacyCheck = await checkAgainstPlan(legacy.dek);
  if (legacyCheck === "does-not-open") return null;
  const anotherDeviceHasACopy = serverCopies.some(
    (copy) => copy.dekType === "device" && copy.keyVersion !== keyVersion,
  );
  if (anotherDeviceHasACopy && legacyCheck !== "opens") return null;

  logger.info("E2EE: Adopting the pre-multi-plan key for the oldest plan");
  await storePlanDEK(legacy.dek, userId, planId);
  await setLegacyDEKPlanId(userId, planId);
  // The copy the server holds for this device is unreadable and the plan's
  // data opens with this key, so put a readable copy in its place.
  if (ownCopyIsUnreadable && legacyCheck === "opens") {
    await replaceOwnDeviceCopy({ userId, planId, dek: legacy.dek, keys });
  }
  return legacy.dek;
}

/**
 * The DEK an older app version stored, when this device may use it for the
 * given plan. The caller has checked the plan is the account's oldest: older
 * app versions only knew that one.
 *
 * - Never a second plan: once the DEK has been matched to a plan, it stays
 *   that plan's (the oldest plan can change if the first one is deleted).
 * - Not on a device whose key the server has deactivated.
 *
 * @param keyVersion this device's key version, or null when it has none
 * @returns the DEK, or null when this device may not use it for the plan
 */
async function findAdoptableLegacyDEK(params: {
  userId: string;
  planId: string;
  keyVersion: number | null;
  keys: Pick<KeysService, "getMyKeys">;
}): Promise<{ dek: CryptoKey } | null> {
  const { userId, planId, keyVersion, keys } = params;
  const dek = await getLegacyDEK(userId);
  if (!dek) return null;

  const boundPlanId = await getLegacyDEKPlanId(userId);
  if (boundPlanId !== null && boundPlanId !== planId) return null;

  if (keyVersion == null) return { dek };
  const serverKeys = await keys.getMyKeys();
  const thisDeviceKey = serverKeys.find((key) => key.keyVersion === keyVersion);
  if (thisDeviceKey && !thisDeviceKey.isActive) return null;
  return { dek };
}

/** What checking a key against a plan's encrypted items found. */
type ContentCheck =
  /** The key decrypts at least one item. */
  | "opens"
  /** The plan has encrypted items and the key decrypts none. */
  | "does-not-open"
  /** The plan has no encrypted item to try. */
  | "nothing-to-check";

/**
 * The encrypted payload of every entry, wish and message a plan holds.
 *
 * A payload that isn't in the app's format is left out: no key opens it, so
 * it says nothing about whether a key is the plan's.
 *
 * @throws when the server can't be reached
 */
async function listEncryptedItems(
  planId: string,
  content: PlanContentApi,
): Promise<EncryptedPayload[]> {
  const lists: { metadata: unknown }[][] = await Promise.all([
    content.entries.listAll(planId),
    content.wishes.listAll(planId),
    content.messages.listAll(planId),
  ]);
  return lists
    .flat()
    .filter(isEncryptedEntry)
    .map((item): unknown => item.metadata.encrypted)
    .filter(isEncryptedPayload);
}

/** True for a value in the app's encrypted text format. */
function isEncryptedPayload(value: unknown): value is EncryptedPayload {
  if (typeof value !== "object" || value === null) return false;
  return (
    "ct" in value &&
    typeof value.ct === "string" &&
    "iv" in value &&
    typeof value.iv === "string"
  );
}

/**
 * Check a key against a plan's encrypted items.
 *
 * - AES-GCM decryption fails for any key but the one an item was encrypted
 *   with, so an item that opens was encrypted with this key.
 * - Every item is tried before giving up, so one damaged item, or one item
 *   under another key, doesn't rule the right key out.
 * - It says nothing about who stored the item: anyone signed in to the
 *   account can add one under a key of their own. See "Several Plans per
 *   Account" in docs/e2ee-security-strategy.md for what the check covers.
 */
async function checkDEKAgainstItems(
  dek: CryptoKey,
  encryptedItems: EncryptedPayload[],
): Promise<ContentCheck> {
  if (encryptedItems.length === 0) return "nothing-to-check";
  for (const encryptedItem of encryptedItems) {
    try {
      await decryptString(encryptedItem, dek);
      return "opens";
    } catch {
      // Expected for a key that isn't this item's: AES-GCM rejects it.
    }
  }
  logger.info("E2EE: A key doesn't open any of the plan's data");
  return "does-not-open";
}

/**
 * Whether a plan's data rules a key out: the plan holds encrypted items and
 * the key opens none of them. For a key that arrived from somewhere else
 * (device linking), before the device keeps it.
 *
 * @returns false when the key opens an item or the plan has none to try
 * @throws when the server can't be reached
 */
export async function isDEKRuledOutByPlanData(
  dek: CryptoKey,
  planId: string,
  content: PlanContentApi,
): Promise<boolean> {
  const encryptedItems = await listEncryptedItems(planId, content);
  return (await checkDEKAgainstItems(dek, encryptedItems)) === "does-not-open";
}

/** Two DEKs are the same key when their raw bytes match. */
async function isSameDEK(
  first: CryptoKey,
  second: CryptoKey,
): Promise<boolean> {
  const [firstBytes, secondBytes] = await Promise.all([
    exportDEK(first),
    exportDEK(second),
  ]);
  return firstBytes === secondBytes;
}

/**
 * Put this device's copy of a plan's DEK in place of the one the server
 * holds for its key. Only for a copy shown to be wrong: the plan's data
 * opens with `dek` and the server's copy holds a different key.
 *
 * A failure is logged and left: the device already holds the right key.
 */
async function replaceOwnDeviceCopy(params: {
  userId: string;
  planId: string;
  dek: CryptoKey;
  keys: Pick<KeysService, "getMyKeys" | "storeDek">;
}): Promise<void> {
  const { userId, planId, dek, keys } = params;
  try {
    const deviceKey = await findActiveDeviceKey(userId, keys);
    if (!deviceKey) return;
    const copy = await wrapDEKForThisDevice(dek, deviceKey);
    await keys.storeDek({
      planId,
      recipientId: userId,
      dekType: "device",
      encryptedDek: copy.encryptedDek,
      keyVersion: copy.keyVersion,
    });
  } catch (error) {
    logger.error("E2EE: Couldn't replace this device's plan key copy", error);
  }
}

/**
 * If this device still holds a pre-multi-plan DEK that hasn't been matched
 * to a plan, record that it belongs to this (currently oldest) plan.
 */
async function bindLegacyDEKToPlan(
  userId: string,
  planId: string,
): Promise<void> {
  const [legacyDEK, boundPlanId] = await Promise.all([
    getLegacyDEK(userId),
    getLegacyDEKPlanId(userId),
  ]);
  if (legacyDEK && boundPlanId === null) {
    await setLegacyDEKPlanId(userId, planId);
  }
}

/**
 * Get the DEKs of several plans the current user owns.
 *
 * Plans this device can't unlock are left out of the result.
 *
 * @param oldestPlanId id of the oldest plan the user owns (see
 *   resolveOwnedPlanDEK)
 * @returns plan id → DEK, in the order of `planIds`
 */
export async function resolveOwnedPlanDEKs(params: {
  userId: string;
  planIds: string[];
  oldestPlanId: string | null;
  keys: PlanKeysApi;
  content: PlanContentApi;
}): Promise<Map<string, CryptoKey>> {
  const { userId, planIds, oldestPlanId, keys, content } = params;
  const deks = new Map<string, CryptoKey>();
  for (const planId of planIds) {
    const dek = await resolveOwnedPlanDEK({
      userId,
      planId,
      isOldestOwnedPlan: planId === oldestPlanId,
      keys,
      content,
    });
    if (dek) deks.set(planId, dek);
  }
  return deks;
}

/**
 * Wrap a plan DEK for this device's key.
 *
 * A device wraps a plan's DEK only for its own key. The server's list of
 * the account's device keys is not proof that a key belongs to one of the
 * owner's devices: anyone signed in to the account can register one. Another
 * device gets a plan's DEK through device linking (confirmed with a code)
 * or a recovery method, never automatically.
 *
 * @param deviceKey this device's key, from ensureDeviceKey or a recovery
 *   flow. This device holds its private half (see findActiveDeviceKey).
 * @returns the copy, as POST /plans expects
 */
export async function wrapDEKForThisDevice(
  dek: CryptoKey,
  deviceKey: DeviceKey,
): Promise<PlanDekCopy> {
  return {
    encryptedDek: await wrapDEK(dek, deviceKey.publicKey),
    keyVersion: deviceKey.keyVersion,
  };
}

/**
 * Make the DEK for a plan that is about to be created, with the device
 * copies to send along.
 *
 * - Account with device keys: a new DEK and the copy for this device's key
 *   (see wrapDEKForThisDevice for why only this one). Call `storePlanDEK`
 *   with the returned DEK once the plan exists.
 * - Account with no keys yet (its first plan): nothing. CryptoProvider sets
 *   up the device key and the plan's DEK after the plan is created.
 *
 * If only the account's other devices have keys, this one registers its key
 * first; otherwise the plan's key would live only in this device's local
 * store, with nothing on the server to fetch it back from.
 *
 * The account's other devices get the new plan's key by linking again or
 * through a recovery method.
 *
 * @returns null for an account with no device keys yet
 * @throws DeviceKeyRevokedError when the server has deactivated this
 *   device's key: a removed device doesn't create plans
 */
export async function prepareNewPlanDEK(
  userId: string,
  keys: Pick<KeysService, "getMyKeys" | "registerKey">,
): Promise<{ dek: CryptoKey; copies: PlanDekCopy[] } | null> {
  // 1. An account with no device key at all: plan setup handles it.
  const myKeys = await keys.getMyKeys();
  if (!myKeys.some(isActiveDeviceKey)) return null;

  // 2. This device's key, registered if it wasn't yet.
  const thisDevice = await ensureDeviceKey(userId, keys);

  // 3. A new DEK, wrapped for this device only.
  const dek = await generateDEK();
  return { dek, copies: [await wrapDEKForThisDevice(dek, thisDevice)] };
}

interface SetUpPlanEncryptionParams {
  userId: string;
  planId: string;
  keys: Pick<
    KeysService,
    | "getMyKeys"
    | "getMyDeks"
    | "setup"
    | "registerKey"
    | "storeDek"
    | "enablePlanE2EE"
  >;
  /**
   * A DEK this device already holds for the plan, when only the server side
   * of setup is missing. Omit to generate one.
   */
  existingDEK?: CryptoKey;
  /**
   * The plan's entries, wishes and messages. With `existingDEK`, lets the
   * plan's data decide when the server's copy for this device holds a
   * different key (step 5). Omit to let the server's copy win.
   */
  content?: PlanContentApi;
}

/**
 * Give a plan its DEK and turn on encryption for it.
 *
 * Used for a plan that has no DEK yet (an account's first plan), and to
 * finish setup when the device holds the DEK but the server has no copy.
 *
 * - A plan gets its DEK from exactly one device. The server decides which
 *   (POST /encryption/setup refuses a plan that already has one), and this
 *   device never uploads a key over one another device established.
 * - A copy the server already holds for this device's key wins over the DEK
 *   on the device: that copy is the plan's DEK. The one exception is a DEK
 *   the device already held (`existingDEK`) that opens one of the plan's
 *   items: it stays, and the server's copy is replaced. As everywhere, that
 *   check isn't authentication (see resolveOwnedPlanDEK).
 * - The DEK is stored on this device first, so the plan is usable even if
 *   the upload fails; the caller retries later with `existingDEK`.
 *
 * @returns the plan's DEK
 * @throws PlanKeyHeldElsewhereError when another device holds the plan's
 *   DEK. Any DEK this device made for the plan has been removed.
 * @throws DeviceKeyRevokedError when the server has deactivated this
 *   device's key
 * @throws when the server calls fail (the DEK is already stored locally)
 */
export async function setUpPlanEncryption({
  userId,
  planId,
  keys,
  existingDEK,
  content,
}: SetUpPlanEncryptionParams): Promise<CryptoKey> {
  // Step 1: the DEK, kept on this device.
  const dek = existingDEK ?? (await generateDEK());
  await storePlanDEK(dek, userId, planId);

  // Step 2: what this device holds and what the server knows.
  const [privateKey, storedPublicKey, keyVersionAtStart, allKeys, copies] =
    await Promise.all([
      getPrivateKey(userId),
      getPublicKey(userId),
      getKeyVersion(userId),
      keys.getMyKeys(),
      keys.getMyDeks(planId, userId),
    ]);

  /** Leave the plan to the device that holds its DEK. */
  const giveUp = async (): Promise<never> => {
    await deletePlanDEK(userId, planId);
    try {
      // So the plan reads as one that needs recovery, not setup.
      await keys.enablePlanE2EE(planId);
    } catch (error) {
      logger.error("E2EE: Couldn't mark the plan as encrypted", error);
    }
    throw new PlanKeyHeldElsewhereError();
  };

  // Step 3: the server's record of this device's key, by key version.
  // A deactivated key means the device was removed: it doesn't re-register
  // itself, and needs recovery or linking instead.
  const recordAtStart =
    keyVersionAtStart != null
      ? allKeys.find((key) => key.keyVersion === keyVersionAtStart)
      : undefined;
  if (recordAtStart && !recordAtStart.isActive) {
    if (!existingDEK) await deletePlanDEK(userId, planId);
    throw new DeviceKeyRevokedError();
  }

  // Step 4: this device's key pair.
  // - Both halves stored: use them.
  // - Only the private half (a device linked by an older app version): the
  //   public half comes from the server's record, if the two really pair.
  // - Otherwise a new pair, which the server has never seen.
  let keyPair: { privateKey: CryptoKey; publicKey: CryptoKey } | null = null;
  if (privateKey && storedPublicKey) {
    keyPair = { privateKey, publicKey: storedPublicKey };
  } else if (privateKey && recordAtStart) {
    const active = await findActiveDeviceKey(userId, keys);
    if (active) keyPair = { privateKey, publicKey: active.publicKey };
  }
  let keyRecord: UserKeyRecord | undefined;
  let publicKeyB64: string;
  if (keyPair) {
    publicKeyB64 = await exportPublicKey(keyPair.publicKey);
    // No key version on the device: an earlier setup may have reached the
    // server without its answer reaching this device. Find it by public key.
    keyRecord =
      recordAtStart ??
      (keyVersionAtStart == null
        ? allKeys
            .filter(
              (key) => isActiveDeviceKey(key) && key.publicKey === publicKeyB64,
            )
            .sort((a, b) => b.keyVersion - a.keyVersion)[0]
        : undefined);
    if (keyRecord && keyVersionAtStart == null) {
      await storeKeyVersion(keyRecord.keyVersion, userId);
    }
  } else {
    keyPair = await generateKeyPair();
    await storePrivateKey(keyPair.privateKey, userId);
    await storePublicKey(keyPair.publicKey, userId);
    publicKeyB64 = await exportPublicKey(keyPair.publicKey);
  }

  /**
   * Upload this device's copy if the server lacks it, then finish.
   * @param ownKeyVersion this device's key version on the server
   */
  const finish = async (
    planDEK: CryptoKey,
    ownKeyVersion: number,
    knownCopies: Pick<DekRecord, "dekType" | "keyVersion">[],
  ): Promise<CryptoKey> => {
    await storeOwnDeviceCopy({
      userId,
      planId,
      dek: planDEK,
      deviceKey: { publicKey: keyPair.publicKey, keyVersion: ownKeyVersion },
      copies: knownCopies,
      keys,
    });
    await keys.enablePlanE2EE(planId);
    return planDEK;
  };

  // Step 5: the server already has a copy for this device. That copy is the
  // plan's DEK, whatever this device made in the meantime.
  const ownCopy = keyRecord
    ? findDeviceCopy(copies, keyRecord.keyVersion)
    : undefined;
  if (ownCopy && keyRecord) {
    let serverDEK: CryptoKey | null = null;
    try {
      serverDEK = await unwrapDEK(ownCopy.encryptedDek, keyPair.privateKey);
    } catch (error) {
      logger.error("E2EE: Couldn't unwrap this device's plan key copy", error);
    }
    if (serverDEK) {
      // 5a. The device already held a different DEK for the plan, and that
      // DEK opens one of the plan's items: it is the plan's. Keep it and
      // put its copy in place of the server's.
      const heldDEKIsThePlans =
        existingDEK !== undefined &&
        content !== undefined &&
        !(await isSameDEK(serverDEK, existingDEK)) &&
        (await checkDEKAgainstItems(
          existingDEK,
          await listEncryptedItems(planId, content),
        )) === "opens";
      if (existingDEK && heldDEKIsThePlans) {
        logger.error(
          "E2EE: The server's key copy for this device isn't the key the device holds for the plan",
        );
        await replaceOwnDeviceCopy({ userId, planId, dek: existingDEK, keys });
        await keys.enablePlanE2EE(planId);
        return existingDEK;
      }

      // 5b. Otherwise the server's copy is the plan's DEK.
      await storePlanDEK(serverDEK, userId, planId);
      return finish(serverDEK, keyRecord.keyVersion, copies);
    }
  }

  // Step 6: a device that had finished setup before, holding the plan's DEK
  // (the server lost its key record or its copy). It uploads its copy.
  if (existingDEK && keyVersionAtStart != null) {
    if (!keyRecord) {
      keyRecord = await keys.registerKey({
        publicKey: publicKeyB64,
        deviceLabel: getDeviceLabel(),
        keyType: "device",
      });
      await storeKeyVersion(keyRecord.keyVersion, userId);
    }
    return finish(dek, keyRecord.keyVersion, copies);
  }

  // Step 7: a device that has never finished setup for this plan.
  // - The plan has a DEK already: another device holds it.
  // - Otherwise ask the server to make this DEK the plan's. It refuses if
  //   another device got there first.
  if (copies.length > 0) return giveUp();
  let keyVersion: number;
  try {
    const result = await keys.setup({
      publicKey: publicKeyB64,
      planId,
      encryptedDek: await wrapDEK(dek, keyPair.publicKey),
      deviceLabel: getDeviceLabel(),
    });
    keyVersion = result.keyVersion;
  } catch (error) {
    const alreadySetUp =
      error instanceof ApiClientError && error.statusCode === 409;
    if (alreadySetUp) return giveUp();
    throw error;
  }
  await storeKeyVersion(keyVersion, userId);

  // This device's copy went up with the setup call.
  return finish(dek, keyVersion, [
    ...copies,
    { dekType: "device", keyVersion },
  ]);
}

/**
 * Upload this device's copy of a plan's DEK when the server has no device
 * copy for its key. Never replaces a copy, and never makes one for another
 * device's key (see wrapDEKForThisDevice).
 *
 * @param copies the plan's copies the server holds, from keys.getMyDeks()
 * @returns true when a copy was uploaded
 */
async function storeOwnDeviceCopy(params: {
  userId: string;
  planId: string;
  dek: CryptoKey;
  deviceKey: DeviceKey;
  copies: Pick<DekRecord, "dekType" | "keyVersion">[];
  keys: Pick<KeysService, "storeDek">;
}): Promise<boolean> {
  const { userId, planId, dek, deviceKey, copies, keys } = params;
  const alreadyStored = copies.some(
    (copy) =>
      copy.dekType === "device" && copy.keyVersion === deviceKey.keyVersion,
  );
  if (alreadyStored) return false;

  const copy = await wrapDEKForThisDevice(dek, deviceKey);
  await keys.storeDek({
    planId,
    recipientId: userId,
    dekType: "device",
    encryptedDek: copy.encryptedDek,
    keyVersion: copy.keyVersion,
  });
  return true;
}

/**
 * Make sure the server holds this device's copy of a plan's DEK.
 *
 * Heals a plan whose device copies were removed on the server while its
 * devices kept the DEK (older app versions did that when they saved a
 * recovery document). Each device puts back its own copy; none is made for
 * another device's key.
 *
 * - Does nothing unless the server lists this device's key as active.
 * - Never replaces a copy the server already has.
 *
 * @param dek the plan's DEK, as this device resolved it
 * @returns true when a copy was uploaded
 * @throws when the server can't be reached; safe to call again
 */
export async function uploadOwnDeviceCopy(params: {
  userId: string;
  planId: string;
  dek: CryptoKey;
  keys: Pick<KeysService, "getMyKeys" | "getMyDeks" | "storeDek">;
}): Promise<boolean> {
  const { userId, planId, dek, keys } = params;
  const deviceKey = await findActiveDeviceKey(userId, keys);
  if (!deviceKey) return false;

  const copies = await keys.getMyDeks(planId, userId);
  return storeOwnDeviceCopy({ userId, planId, dek, deviceKey, copies, keys });
}

/** This device's registered key pair, as recovery flows need it. */
export interface DeviceKey {
  publicKey: CryptoKey;
  keyVersion: number;
}

/**
 * This device's key, when the server still lists it as active.
 *
 * The server's record at this device's key version has to be this device's
 * key: the same public key the device stored, or one that really pairs with
 * the private key on this device. Devices linked by app versions before
 * 1.5.0 kept only the private half, so for those the public key comes from
 * the server's record once it has passed that check.
 *
 * @returns null when the device has no key that the server lists as active
 */
async function findActiveDeviceKey(
  userId: string,
  keys: Pick<KeysService, "getMyKeys">,
): Promise<DeviceKey | null> {
  const [privateKey, storedPublicKey, keyVersion] = await Promise.all([
    getPrivateKey(userId),
    getPublicKey(userId),
    getKeyVersion(userId),
  ]);
  if (!privateKey || keyVersion == null) return null;

  // Step 1: the server's record of this device's key.
  const myKeys = await keys.getMyKeys();
  const record = myKeys.find(
    (key) => key.keyVersion === keyVersion && key.isActive,
  );
  if (!record) return null;
  if (
    storedPublicKey &&
    (await exportPublicKey(storedPublicKey)) === record.publicKey
  ) {
    return { publicKey: storedPublicKey, keyVersion };
  }

  // Step 2: the public half is missing here, or the server's record at this
  // key version holds a different key. Check that the server's copy pairs
  // with the private key, by wrapping a throwaway key with it and unwrapping
  // that with the private key. A record that doesn't pair is another
  // device's key, and a copy uploaded under its version would be useless.
  // A record that can't even be imported doesn't pair either.
  let serverPublicKey: CryptoKey;
  try {
    serverPublicKey = await importPublicKey(record.publicKey);
    const probe = await generateDEK();
    await unwrapDEK(await wrapDEK(probe, serverPublicKey), privateKey);
  } catch (error) {
    logger.error(
      "E2EE: The server's key record doesn't match this device's private key",
      error,
    );
    return null;
  }

  // Step 3: keep it.
  await storePublicKey(serverPublicKey, userId);
  return { publicKey: serverPublicKey, keyVersion };
}

/**
 * A device key for a recovery flow to wrap recovered DEKs for.
 *
 * Reuses this device's key when the server still has it, so plans the device
 * already unlocks keep working. Otherwise makes a new key pair, kept in
 * memory until `register` is called. Call `register` only once a DEK has
 * been recovered, so a failed recovery leaves nothing behind.
 *
 * On a device whose key the server deactivated (reported lost), `register`
 * first retires the DEK an app version before 1.5.0 stored. Such a device
 * never adopts that DEK, and a new key must not change that: what the
 * device gets back is what the recovery method returns.
 *
 * @param labelSuffix device label suffix for a newly registered key
 */
export async function prepareDeviceKeyForRecovery(
  userId: string,
  keys: Pick<KeysService, "getMyKeys" | "registerKey">,
  labelSuffix = "recovered",
): Promise<{
  /** Base64 SPKI of the key the recovered DEKs will be wrapped for */
  publicKeyB64: string;
  /** Persist and register the key if it is new */
  register: () => Promise<DeviceKey>;
}> {
  const activeDeviceKey = await findActiveDeviceKey(userId, keys);
  if (activeDeviceKey) {
    return {
      publicKeyB64: await exportPublicKey(activeDeviceKey.publicKey),
      register: () => Promise.resolve(activeDeviceKey),
    };
  }

  const wasDeactivated = await isDeviceKeyDeactivated(userId, keys);
  const keyPair = await generateKeyPair();
  const publicKeyB64 = await exportPublicKey(keyPair.publicKey);
  return {
    publicKeyB64,
    register: async () => {
      // Before the new key exists: once it does, nothing tells this device
      // apart from one that was never reported lost.
      if (wasDeactivated) await retireLegacyDEK(userId);
      await storePrivateKey(keyPair.privateKey, userId);
      await storePublicKey(keyPair.publicKey, userId);
      const keyRecord = await keys.registerKey({
        publicKey: publicKeyB64,
        deviceLabel: getDeviceLabel(labelSuffix),
        keyType: "device",
      });
      await storeKeyVersion(keyRecord.keyVersion, userId);
      return { publicKey: keyPair.publicKey, keyVersion: keyRecord.keyVersion };
    },
  };
}

/**
 * Whether the server has deactivated the key this device holds (the device
 * was removed or reported lost from another device).
 *
 * @returns false when the device has no key, or the server no longer lists
 *   its key at all
 * @throws when the server can't be reached
 */
export async function isDeviceKeyDeactivated(
  userId: string,
  keys: Pick<KeysService, "getMyKeys">,
): Promise<boolean> {
  const keyVersion = await getKeyVersion(userId);
  if (keyVersion == null) return false;
  const myKeys = await keys.getMyKeys();
  const record = myKeys.find((key) => key.keyVersion === keyVersion);
  return record !== undefined && !record.isActive;
}

/**
 * Make sure this device has a key pair that the server knows.
 *
 * For an account that owns no plan. Plan setup is what normally creates the
 * device key, and a trusted contact needs one before a plan's owner can
 * share that plan's DEK with them.
 *
 * - Reuses this device's key when the server still lists it as active.
 * - Otherwise registers a new key pair, unless the server deactivated this
 *   device's key: a removed device doesn't re-register itself. (Recovery and
 *   linking still can, since there the person proves who they are.)
 *
 * @returns this device's public key and its server key version
 * @throws DeviceKeyRevokedError when the server has deactivated this
 *   device's key
 * @throws when the server can't be reached; safe to call again
 */
export async function ensureDeviceKey(
  userId: string,
  keys: Pick<KeysService, "getMyKeys" | "registerKey">,
): Promise<DeviceKey> {
  if (await isDeviceKeyDeactivated(userId, keys)) {
    throw new DeviceKeyRevokedError();
  }

  // An empty suffix leaves the device label as the plain device name.
  const prepared = await prepareDeviceKeyForRecovery(userId, keys, "");
  return prepared.register();
}

/**
 * Keep a plan DEK that a recovery method gave back (Legacy Made recovery or
 * the recovery document): store it on this device and upload the copy
 * wrapped for this device's key.
 *
 * One exception, the same rule as plan setup: when the device already holds
 * a different DEK for the plan and that DEK opens one of the plan's items,
 * the device keeps its own. A recovery copy is something any signed-in
 * session can replace, so it must not overwrite a key that is working here.
 *
 * The upload comes last and may fail without failing the call: the plan
 * opens on this device either way.
 * - When the server has no copy for this device's key, the copy is uploaded
 *   the next time the plan is opened (see useDeviceCopySyncMutation).
 * - When the server already has a copy for this device's key, that copy
 *   stays as it is: the later upload never replaces a stored copy.
 *
 * @param dek the DEK the recovery method returned
 * @returns "kept-own-key" when the device's own DEK was kept instead
 * @throws when the plan's items can't be read to check a DEK the device
 *   already holds, or the DEK can't be stored on this device. Nothing was
 *   stored then; calling again is safe.
 */
export async function adoptRecoveredPlanDEK(
  dek: CryptoKey,
  params: {
    userId: string;
    planId: string;
    deviceKey: DeviceKey;
    keys: Pick<KeysService, "storeDek">;
    content: PlanContentApi;
  },
): Promise<"adopted" | "kept-own-key"> {
  const { userId, planId, deviceKey, keys, content } = params;

  // Step 1: a different DEK already on this device wins when the plan's
  // data opens with it.
  const heldDEK = await getPlanDEK(userId, planId);
  const keepsOwnKey =
    heldDEK !== null &&
    !(await isSameDEK(heldDEK, dek)) &&
    (await checkDEKAgainstItems(
      heldDEK,
      await listEncryptedItems(planId, content),
    )) === "opens";
  if (keepsOwnKey) {
    logger.error(
      "E2EE: A recovered key isn't the key this device holds for the plan",
    );
  }
  const dekToKeep = keepsOwnKey && heldDEK ? heldDEK : dek;

  // Step 2: store it on this device. From here the plan opens.
  await storePlanDEK(dekToKeep, userId, planId);

  // Step 3: upload this device's copy of it.
  try {
    await keys.storeDek({
      planId,
      recipientId: userId,
      dekType: "device",
      encryptedDek: await wrapDEK(dekToKeep, deviceKey.publicKey),
      keyVersion: deviceKey.keyVersion,
    });
  } catch (error) {
    logger.error(
      "E2EE: Couldn't upload this device's copy of a recovered plan key",
      error,
      { planId },
    );
  }
  return keepsOwnKey ? "kept-own-key" : "adopted";
}

/** What became of the plan DEKs a recovery method gave back. */
export interface RecoveredPlanKeysOutcome {
  /** Plans whose recovered DEK is now on this device */
  adoptedPlanIds: string[];
  /**
   * Plans where the device kept the DEK it already held: the recovered one
   * was a different key, and the plan's data opens with the device's.
   */
  keptOwnKeyPlanIds: string[];
  /**
   * Plans whose DEK isn't on this device: it couldn't be checked against the
   * plan's items (the server couldn't be reached) or couldn't be stored.
   */
  failedPlanIds: string[];
}

/**
 * Keep the plan DEKs a recovery method gave back (Legacy Made recovery or
 * the recovery document) on this device, plan by plan.
 *
 * 1. A device upgraded from before 1.5.0 may still hold its key where older
 *    versions stored it. When the oldest plan is among the plans recovered,
 *    that key is moved to it first, under the rules of resolveOwnedPlanDEK,
 *    so a recovered key can't take the place of one that works here. If
 *    that can't be done (the plan's items can't be read), the oldest plan
 *    is left out and reported as failed; the others go on.
 * 2. Register the device key. On a device whose key was deactivated this
 *    also retires the pre-1.5.0 key (see prepareDeviceKeyForRecovery), so
 *    step 1 comes first.
 * 3. Keep each plan's DEK (see adoptRecoveredPlanDEK). One plan failing
 *    doesn't stop the others.
 *
 * @param recovered the DEKs the recovery method returned, by plan
 * @param params.device from prepareDeviceKeyForRecovery, not yet registered
 * @param params.oldestPlanId id of the oldest plan the user owns
 * @returns what happened to each plan
 * @throws when no plan's DEK ended up on this device. The device key is
 *   registered by then unless the only plan recovered failed at step 1.
 */
export async function keepRecoveredPlanDEKs(
  recovered: readonly { planId: string; dek: CryptoKey }[],
  params: {
    userId: string;
    oldestPlanId: string | null;
    device: { register: () => Promise<DeviceKey> };
    keys: PlanKeysApi;
    content: PlanContentApi;
  },
): Promise<RecoveredPlanKeysOutcome> {
  const { userId, oldestPlanId, device, keys, content } = params;

  const outcome: RecoveredPlanKeysOutcome = {
    adoptedPlanIds: [],
    keptOwnKeyPlanIds: [],
    failedPlanIds: [],
  };
  let lastError: unknown = null;
  let plansToKeep = recovered;

  // Step 1: the pre-1.5.0 key, if this device still holds one that a plan
  // may take. A retired one is left alone: there is nothing to settle.
  const recoversOldestPlan =
    oldestPlanId !== null &&
    recovered.some(({ planId }) => planId === oldestPlanId);
  const holdsUsableLegacyDEK =
    (await getLegacyDEK(userId)) !== null &&
    !(await isLegacyDEKRetired(userId));
  if (recoversOldestPlan && holdsUsableLegacyDEK) {
    try {
      await resolveOwnedPlanDEK({
        userId,
        planId: oldestPlanId,
        isOldestOwnedPlan: true,
        keys,
        content,
      });
    } catch (error) {
      // Without this step a recovered key could replace a working one, so
      // the oldest plan waits for another try.
      lastError = error;
      outcome.failedPlanIds.push(oldestPlanId);
      plansToKeep = recovered.filter(({ planId }) => planId !== oldestPlanId);
      logger.error(
        "E2EE: Couldn't settle the pre-1.5.0 key before recovery",
        error,
        { planId: oldestPlanId },
      );
    }
  }
  if (plansToKeep.length === 0) {
    throw lastError ?? new Error("No plan key was recovered");
  }

  // Step 2: the key the copies are wrapped for.
  const deviceKey = await device.register();

  // Step 3: each plan by itself.
  for (const { planId, dek } of plansToKeep) {
    try {
      const result = await adoptRecoveredPlanDEK(dek, {
        userId,
        planId,
        deviceKey,
        keys,
        content,
      });
      if (result === "kept-own-key") {
        outcome.keptOwnKeyPlanIds.push(planId);
      } else {
        outcome.adoptedPlanIds.push(planId);
      }
    } catch (error) {
      lastError = error;
      outcome.failedPlanIds.push(planId);
      logger.error("E2EE: Couldn't keep a recovered plan key", error, {
        planId,
      });
    }
  }
  if (
    outcome.adoptedPlanIds.length === 0 &&
    outcome.keptOwnKeyPlanIds.length === 0
  ) {
    throw lastError ?? new Error("No plan key was recovered");
  }
  return outcome;
}
