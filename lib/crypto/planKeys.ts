/**
 * Plan Keys
 *
 * Each plan has its own DEK. A device holds one RSA key pair, and gets a
 * plan's DEK by unwrapping the copy the server keeps for that key pair, then
 * caches it in SecureStore under the plan's id.
 *
 * App versions before multi-plan stored a single DEK per account. That copy
 * is only ever adopted for the account's oldest plan, and only on a device
 * the server has no usable key record for (see resolveOwnedPlanDEK step 3).
 */

import type { DekRecord, KeysService, UserKeyRecord } from "@/api/keys";
import type { PlanDekCopy } from "@/api/types";
import { logger } from "@/lib/logger";

import { getDeviceLabel } from "./deviceLabel";
import {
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

interface ResolveOwnedPlanDEKParams {
  userId: string;
  planId: string;
  /**
   * True when this is the oldest plan the user owns. Only that plan can be
   * the one an older app version stored its single DEK for.
   */
  isOldestOwnedPlan: boolean;
  keys: PlanKeysApi;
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
}: ResolveOwnedPlanDEKParams): Promise<CryptoKey | null> {
  // Step 1: the DEK is already on this device.
  const cached = await getPlanDEK(userId, planId);
  if (cached) return cached;

  // Step 2: unwrap the copy the server holds for this device's key.
  const [privateKey, keyVersion] = await Promise.all([
    getPrivateKey(userId),
    getKeyVersion(userId),
  ]);
  if (privateKey && keyVersion != null) {
    const copies = await keys.getMyDeks(planId, userId);
    const deviceCopy = findDeviceCopy(copies, keyVersion);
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
  // - Not when the server knows this device's key: then a missing copy means
  //   the plan really isn't unlocked here.
  if (!isOldestOwnedPlan) return null;
  const legacyDEK = await getLegacyDEK(userId);
  if (!legacyDEK) return null;

  const boundPlanId = await getLegacyDEKPlanId(userId);
  if (boundPlanId !== null && boundPlanId !== planId) return null;

  if (keyVersion != null) {
    const serverKeys = await keys.getMyKeys();
    const serverKnowsThisDevice = serverKeys.some(
      (key) => key.keyVersion === keyVersion,
    );
    if (serverKnowsThisDevice) return null;
  }

  logger.info("E2EE: Adopting the pre-multi-plan key for the oldest plan");
  await storePlanDEK(legacyDEK, userId, planId);
  await setLegacyDEKPlanId(userId, planId);
  return legacyDEK;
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
}): Promise<Map<string, CryptoKey>> {
  const { userId, planIds, oldestPlanId, keys } = params;
  const deks = new Map<string, CryptoKey>();
  for (const planId of planIds) {
    const dek = await resolveOwnedPlanDEK({
      userId,
      planId,
      isOldestOwnedPlan: planId === oldestPlanId,
      keys,
    });
    if (dek) deks.set(planId, dek);
  }
  return deks;
}

/**
 * Wrap a plan DEK for each of the user's active device keys.
 * @param myKeys the user's key records, from keys.getMyKeys()
 * @returns one copy per active device key, as POST /plans expects
 */
export async function wrapDEKForOwnDevices(
  dek: CryptoKey,
  myKeys: UserKeyRecord[],
): Promise<PlanDekCopy[]> {
  const deviceKeys = myKeys.filter(
    (key) => key.isActive && key.keyType === "device",
  );

  const copies: PlanDekCopy[] = [];
  for (const key of deviceKeys) {
    const publicKey = await importPublicKey(key.publicKey);
    copies.push({
      encryptedDek: await wrapDEK(dek, publicKey),
      keyVersion: key.keyVersion,
    });
  }
  return copies;
}

/**
 * Make the DEK for a plan that is about to be created, with the device
 * copies to send along.
 *
 * - Account with device keys: a new DEK and one copy per device key. Call
 *   `storePlanDEK` with the returned DEK once the plan exists.
 * - Account with no keys yet (its first plan): nothing. CryptoProvider sets
 *   up the device key and the plan's DEK after the plan is created.
 *
 * @returns null for an account with no device keys yet
 */
export async function prepareNewPlanDEK(
  keys: Pick<KeysService, "getMyKeys">,
): Promise<{ dek: CryptoKey; copies: PlanDekCopy[] } | null> {
  const myKeys = await keys.getMyKeys();
  const hasDeviceKey = myKeys.some(
    (key) => key.isActive && key.keyType === "device",
  );
  if (!hasDeviceKey) return null;

  const dek = await generateDEK();
  const copies = await wrapDEKForOwnDevices(dek, myKeys);
  return { dek, copies };
}

interface SetUpPlanEncryptionParams {
  userId: string;
  planId: string;
  keys: Pick<
    KeysService,
    "getMyKeys" | "setup" | "registerKey" | "storeDek" | "enablePlanE2EE"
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
 * The DEK is stored on this device first, so the plan is usable even if the
 * upload fails; the caller retries the upload later with `existingDEK`.
 *
 * @returns the plan's DEK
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

  // Step 2: what the server knows about this account's keys.
  const [privateKey, storedPublicKey, keyVersion, allKeys] = await Promise.all([
    getPrivateKey(userId),
    getPublicKey(userId),
    getKeyVersion(userId),
    keys.getMyKeys(true),
  ]);
  const serverKnowsThisDevice =
    privateKey !== null &&
    keyVersion != null &&
    allKeys.some((key) => key.keyVersion === keyVersion && key.isActive);

  // Step 3: this device's key pair, registered with the server.
  // - Known to the server already: nothing to do.
  // - The account's very first key: registered together with the plan's
  //   first DEK copy by POST /encryption/setup, which only accepts an account
  //   with no keys.
  // - Otherwise (the server lost this device's key, or never got it):
  //   registered as one more device key.
  let registeredKeys = allKeys;
  if (!serverKnowsThisDevice) {
    let publicKey = storedPublicKey;
    if (!privateKey || !publicKey) {
      const keyPair = await generateKeyPair();
      await storePrivateKey(keyPair.privateKey, userId);
      await storePublicKey(keyPair.publicKey, userId);
      publicKey = keyPair.publicKey;
    }
    const publicKeyB64 = await exportPublicKey(publicKey);

    if (allKeys.length === 0) {
      const { keyVersion: firstKeyVersion } = await keys.setup({
        publicKey: publicKeyB64,
        planId,
        encryptedDek: await wrapDEK(dek, publicKey),
        deviceLabel: getDeviceLabel(),
      });
      await storeKeyVersion(firstKeyVersion, userId);
      await keys.enablePlanE2EE(planId);
      return dek;
    }

    const keyRecord = await keys.registerKey({
      publicKey: publicKeyB64,
      deviceLabel: getDeviceLabel(),
      keyType: "device",
    });
    await storeKeyVersion(keyRecord.keyVersion, userId);
    registeredKeys = [...allKeys, keyRecord];
  }

  // Step 4: a copy of the DEK for each of the account's devices.
  const copies = await wrapDEKForOwnDevices(dek, registeredKeys);
  for (const copy of copies) {
    await keys.storeDek({
      planId,
      recipientId: userId,
      dekType: "device",
      encryptedDek: copy.encryptedDek,
      keyVersion: copy.keyVersion,
    });
  }

  // Step 5: mark the plan as encrypted.
  await keys.enablePlanE2EE(planId);
  return dek;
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
 * - Otherwise registers a new key pair.
 *
 * @returns this device's public key and its server key version
 * @throws when the server can't be reached; safe to call again
 */
export async function ensureDeviceKey(
  userId: string,
  keys: Pick<KeysService, "getMyKeys" | "registerKey">,
): Promise<DeviceKey> {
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
