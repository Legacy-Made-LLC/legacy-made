/**
 * Plan Keys
 *
 * Each plan has its own DEK. A device holds one RSA key pair, and gets a
 * plan's DEK by unwrapping the copy the server keeps for that key pair, then
 * caches it in SecureStore under the plan's id.
 *
 * App versions before multi-plan stored a single DEK per account. That copy
 * is only ever adopted for the account's oldest plan, and only when the
 * server has nothing better for this device (see resolveOwnedPlanDEK step 3).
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
  exportPublicKey,
  generateDEK,
  generateKeyPair,
  getKeyVersion,
  getLegacyDEK,
  getLegacyDEKPlanId,
  getPlanDEK,
  getPrivateKey,
  getPublicKey,
  importPublicKey,
  setLegacyDEKPlanId,
  storeKeyVersion,
  storePlanDEK,
  storePrivateKey,
  storePublicKey,
  unwrapDEK,
  wrapDEK,
} from "./keys";

/** The parts of the keys API the plan-key helpers call. */
type PlanKeysApi = Pick<KeysService, "getMyDeks" | "getMyKeys">;

/**
 * The parts of the content APIs used to check a key against what a plan
 * already holds (see resolveOwnedPlanDEK step 3).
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
  /**
   * Lets a key from an older app version be checked against the plan's data.
   * Without it, such a key is not adopted once another device has a copy.
   */
  content?: PlanContentApi;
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

  // Step 2: unwrap the copy the server holds for this device's key.
  const [privateKey, keyVersion] = await Promise.all([
    getPrivateKey(userId),
    getKeyVersion(userId),
  ]);
  let serverCopies: DekRecord[] = [];
  if (privateKey && keyVersion != null) {
    serverCopies = await keys.getMyDeks(planId, userId);
    const deviceCopy = findDeviceCopy(serverCopies, keyVersion);
    if (deviceCopy) {
      try {
        const dek = await unwrapDEK(deviceCopy.encryptedDek, privateKey);
        await storePlanDEK(dek, userId, planId);
        if (isOldestOwnedPlan) await bindLegacyDEKToPlan(userId, planId);
        return dek;
      } catch (error) {
        logger.error(
          "E2EE: Couldn't unwrap this device's plan key copy",
          error,
        );
      }
    }
  }

  // Step 3: adopt the DEK an older app version stored, for the one plan it
  // can belong to.
  // - Only the account's oldest plan: older app versions only knew that one.
  // - Never a second plan: once the DEK has been matched to a plan, it stays
  //   that plan's (the oldest plan can change if the first one is deleted).
  // - Not on a device whose key the server has deactivated.
  // - On a device the server lists as active, when the plan has no device
  //   copy for any of the account's keys. Older app versions left a plan
  //   that way when they saved a recovery document (the save replaced every
  //   copy), while each of the account's devices kept the DEK.
  // - When another device already has a copy (it upgraded first and put its
  //   own back), only if the DEK decrypts something the plan holds. No
  //   device uploads a copy for another, so this device has to show its key
  //   is the plan's before it uploads its own (see uploadOwnDeviceCopy).
  if (!isOldestOwnedPlan) return null;
  const legacyDEK = await getLegacyDEK(userId);
  if (!legacyDEK) return null;

  const boundPlanId = await getLegacyDEKPlanId(userId);
  if (boundPlanId !== null && boundPlanId !== planId) return null;

  if (keyVersion != null) {
    const serverKeys = await keys.getMyKeys();
    const thisDeviceKey = serverKeys.find(
      (key) => key.keyVersion === keyVersion,
    );
    if (thisDeviceKey) {
      if (!thisDeviceKey.isActive) return null;
      const planHasDeviceCopy = serverCopies.some(
        (copy) => copy.dekType === "device",
      );
      if (
        planHasDeviceCopy &&
        !(content && (await dekOpensPlanContent(legacyDEK, planId, content)))
      ) {
        return null;
      }
    }
  }

  logger.info("E2EE: Adopting the pre-multi-plan key for the oldest plan");
  await storePlanDEK(legacyDEK, userId, planId);
  await setLegacyDEKPlanId(userId, planId);
  return legacyDEK;
}

/**
 * Check a key against what a plan already holds.
 *
 * AES-GCM decryption fails for any key but the one the item was encrypted
 * with, so one item is enough.
 *
 * @returns true when the key decrypts one of the plan's encrypted items;
 *   false when it doesn't, or when the plan has no encrypted item to try
 * @throws when the server can't be reached
 */
async function dekOpensPlanContent(
  dek: CryptoKey,
  planId: string,
  content: PlanContentApi,
): Promise<boolean> {
  const lists: (() => Promise<{ metadata: unknown }[]>)[] = [
    () => content.entries.listAll(planId),
    () => content.wishes.listAll(planId),
    () => content.messages.listAll(planId),
  ];
  for (const list of lists) {
    const encryptedItem = (await list()).find(isEncryptedEntry);
    if (!encryptedItem) continue;
    try {
      await decryptString(encryptedItem.metadata.encrypted, dek);
      return true;
    } catch {
      // Expected for a key that isn't this plan's: AES-GCM rejects it.
      logger.info("E2EE: The pre-multi-plan key doesn't open this plan's data");
      return false;
    }
  }
  return false;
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
 *   resolveOwnedPlanDEK step 3)
 * @returns plan id → DEK, in the order of `planIds`
 */
export async function resolveOwnedPlanDEKs(params: {
  userId: string;
  planIds: string[];
  oldestPlanId: string | null;
  keys: PlanKeysApi;
  content?: PlanContentApi;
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
 *   flow. Its public half comes from this device, not from the server.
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
 *   on the device: that copy is the plan's DEK.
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
    try {
      const planDEK = await unwrapDEK(ownCopy.encryptedDek, keyPair.privateKey);
      await storePlanDEK(planDEK, userId, planId);
      return await finish(planDEK, keyRecord.keyVersion, copies);
    } catch (error) {
      logger.error("E2EE: Couldn't unwrap this device's plan key copy", error);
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
 * Devices linked by app versions before 1.5.0 kept only the private half of
 * their key pair. For those the public key comes from the server's record:
 * it is kept only if it really pairs with the private key on this device.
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
  if (storedPublicKey) return { publicKey: storedPublicKey, keyVersion };

  // Step 2: the public half is missing here. Check that the server's copy
  // pairs with the private key, by wrapping a throwaway key with it and
  // unwrapping that with the private key.
  const serverPublicKey = await importPublicKey(record.publicKey);
  try {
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

  const keyPair = await generateKeyPair();
  const publicKeyB64 = await exportPublicKey(keyPair.publicKey);
  return {
    publicKeyB64,
    register: async () => {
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
  const keyVersion = await getKeyVersion(userId);
  if (keyVersion != null) {
    const myKeys = await keys.getMyKeys();
    const record = myKeys.find((key) => key.keyVersion === keyVersion);
    if (record && !record.isActive) throw new DeviceKeyRevokedError();
  }

  // An empty suffix leaves the device label as the plain device name.
  const prepared = await prepareDeviceKeyForRecovery(userId, keys, "");
  return prepared.register();
}

/**
 * Keep a recovered plan DEK: store it on this device and upload the copy
 * wrapped for this device's key.
 */
export async function adoptRecoveredPlanDEK(
  dek: CryptoKey,
  params: {
    userId: string;
    planId: string;
    deviceKey: DeviceKey;
    keys: Pick<KeysService, "storeDek">;
  },
): Promise<void> {
  const { userId, planId, deviceKey, keys } = params;
  await storePlanDEK(dek, userId, planId);
  await keys.storeDek({
    planId,
    recipientId: userId,
    dekType: "device",
    encryptedDek: await wrapDEK(dek, deviceKey.publicKey),
    keyVersion: deviceKey.keyVersion,
  });
}
