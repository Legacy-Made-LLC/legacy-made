/**
 * Per-plan key resolution and setup, with real Web Crypto, an in-memory
 * SecureStore and an in-memory stand-in for the keys API.
 */
// Node's built-in Web Crypto (globalThis.crypto, Node 19+)
jest.mock("react-native-quick-crypto", () => ({
  __esModule: true,
  default: {
    subtle: globalThis.crypto.subtle,
    getRandomValues: (array: Uint8Array) =>
      globalThis.crypto.getRandomValues(array),
  },
}));

jest.mock("expo-secure-store", () => {
  const items = new Map<string, string>();
  return {
    __esModule: true,
    AFTER_FIRST_UNLOCK: 1,
    setItemAsync: async (key: string, value: string) => {
      items.set(key, value);
    },
    getItemAsync: async (key: string) => items.get(key) ?? null,
    deleteItemAsync: async (key: string) => {
      items.delete(key);
    },
    __clear: () => items.clear(),
  };
});

jest.mock("./deviceLabel", () => ({
  getDeviceLabel: (suffix?: string) =>
    suffix ? `Test device (${suffix})` : "Test device",
}));

jest.mock("@/lib/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { ApiClientError } from "@/api/errors";
import type { DekRecord, UserKeyRecord } from "@/api/keys";
import * as SecureStore from "expo-secure-store";

import { encryptString } from "./aes";
import {
  exportDEK,
  exportPublicKey,
  generateDEK,
  generateKeyPair,
  getKeyVersion,
  getLegacyDEKPlanId,
  getPlanDEK,
  getPrivateKey,
  getPublicKey,
  retireLegacyDEK,
  storeDEK,
  storeKeyVersion,
  storePlanDEK,
  storePrivateKey,
  storePublicKey,
  unwrapDEK,
  wrapDEK,
} from "./keys";
import {
  adoptRecoveredPlanDEK,
  DeviceKeyRevokedError,
  ensureDeviceKey,
  isDEKRuledOutByPlanData,
  isDeviceKeyDeactivated,
  keepRecoveredPlanDEKs,
  type PlanContentApi,
  PlanKeyHeldElsewhereError,
  prepareDeviceKeyForRecovery,
  prepareNewPlanDEK,
  resolveOwnedPlanDEK,
  setUpPlanEncryption,
  uploadOwnDeviceCopy,
} from "./planKeys";

const USER_ID = "user_1";
const OLDEST_PLAN = "plan-oldest";
const NEWER_PLAN = "plan-newer";

/** In-memory stand-in for the parts of the keys API the helpers call. */
function makeFakeKeysApi() {
  const keyRecords: UserKeyRecord[] = [];
  const dekRecords: DekRecord[] = [];
  const e2eeEnabledPlans: string[] = [];
  const calls: string[] = [];

  /** Add a key record the way the server would, with the next version. */
  const addKey = (
    publicKey: string,
    overrides: Partial<UserKeyRecord> = {},
  ): UserKeyRecord => {
    const record: UserKeyRecord = {
      id: `key-${keyRecords.length + 1}`,
      userId: USER_ID,
      publicKey,
      keyVersion: keyRecords.length + 1,
      deviceLabel: null,
      keyType: "device",
      isActive: true,
      deactivatedAt: null,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      ...overrides,
    };
    keyRecords.push(record);
    return record;
  };

  /** Add a DEK copy the way the server would. */
  const addDek = (
    planId: string,
    keyVersion: number,
    encryptedDek: string,
    dekType: DekRecord["dekType"] = "device",
  ): DekRecord => {
    const record = {
      id: `dek-${dekRecords.length + 1}`,
      planId,
      ownerId: USER_ID,
      recipientId: USER_ID,
      dekType,
      encryptedDek,
      keyVersion,
      createdAt: "2026-01-01T00:00:00Z",
    } as DekRecord;
    dekRecords.push(record);
    return record;
  };

  return {
    keyRecords,
    dekRecords,
    e2eeEnabledPlans,
    calls,
    addKey,
    addDek,
    api: {
      // Like the server: every key, deactivated ones included.
      getMyKeys: async () => {
        calls.push("getMyKeys");
        return [...keyRecords];
      },
      getMyDeks: async (planId: string) => {
        calls.push("getMyDeks");
        return dekRecords.filter((dek) => dek.planId === planId);
      },
      // Like the server: refuses a plan that already has a DEK or is marked
      // encrypted, and reuses a device key that is already registered.
      setup: async (data: {
        publicKey: string;
        planId: string;
        encryptedDek: string;
      }) => {
        calls.push("setup");
        const planHasKey =
          dekRecords.some((dek) => dek.planId === data.planId) ||
          e2eeEnabledPlans.includes(data.planId);
        if (planHasKey) {
          throw new ApiClientError("Encryption already set up", 409);
        }
        const key =
          keyRecords.find(
            (record) =>
              record.publicKey === data.publicKey &&
              record.keyType === "device" &&
              record.isActive,
          ) ?? addKey(data.publicKey);
        addDek(data.planId, key.keyVersion, data.encryptedDek);
        return { keyVersion: key.keyVersion };
      },
      registerKey: async (data: { publicKey: string }) => {
        calls.push("registerKey");
        return addKey(data.publicKey);
      },
      // Like the server: one copy per plan, key version and type.
      storeDek: async (data: {
        planId: string;
        keyVersion: number;
        encryptedDek: string;
      }) => {
        calls.push("storeDek");
        const existing = dekRecords.find(
          (dek) =>
            dek.planId === data.planId &&
            dek.keyVersion === data.keyVersion &&
            dek.dekType === "device",
        );
        if (existing) {
          existing.encryptedDek = data.encryptedDek;
          return existing;
        }
        return addDek(data.planId, data.keyVersion, data.encryptedDek);
      },
      enablePlanE2EE: async (planId: string) => {
        calls.push("enablePlanE2EE");
        if (!e2eeEnabledPlans.includes(planId)) e2eeEnabledPlans.push(planId);
      },
    },
  };
}

type FakeKeys = ReturnType<typeof makeFakeKeysApi>;
/** The fake, typed as the API the helpers expect. */
function apiOf(fake: FakeKeys) {
  return fake.api as unknown as Parameters<
    typeof setUpPlanEncryption
  >[0]["keys"] &
    Parameters<typeof resolveOwnedPlanDEK>[0]["keys"];
}

/** Give this device a key pair the server knows about. */
async function registerThisDevice(fake: FakeKeys): Promise<CryptoKeyPair> {
  const keyPair = await generateKeyPair();
  await storePrivateKey(keyPair.privateKey, USER_ID);
  await storePublicKey(keyPair.publicKey, USER_ID);
  const record = fake.addKey(await exportPublicKey(keyPair.publicKey));
  await storeKeyVersion(record.keyVersion, USER_ID);
  return keyPair;
}

/**
 * A plan's content as the server stores it: one wish per key given,
 * encrypted with that key. A null stands for an item that isn't encrypted.
 */
async function planContentEncryptedWith(
  ...deks: (CryptoKey | null)[]
): Promise<PlanContentApi> {
  const wishes = await Promise.all(
    deks.map(async (dek) =>
      dek
        ? {
            metadata: {
              isEncrypted: true,
              encrypted: await encryptString("{}", dek),
            },
          }
        : { metadata: { someField: "not encrypted" } },
    ),
  );
  return {
    entries: { listAll: async () => [] },
    wishes: { listAll: async () => wishes },
    messages: { listAll: async () => [] },
  } as unknown as PlanContentApi;
}

/** A plan that holds nothing encrypted, so no key can be checked against it. */
const NOTHING_ENCRYPTED = {
  entries: { listAll: async () => [] },
  wishes: { listAll: async () => [] },
  messages: { listAll: async () => [] },
} as unknown as PlanContentApi;

/**
 * Another of the account's devices that upgraded first: it holds the plan's
 * DEK and has put its own copy back on the server.
 */
async function addUpgradedTablet(
  fake: FakeKeys,
  planDEK: CryptoKey,
): Promise<void> {
  const tablet = await generateKeyPair();
  const tabletKey = fake.addKey(await exportPublicKey(tablet.publicKey));
  fake.addDek(
    OLDEST_PLAN,
    tabletKey.keyVersion,
    await wrapDEK(planDEK, tablet.publicKey),
  );
}

/** Two DEKs are the same key when their raw bytes match. */
async function expectSameDEK(
  actual: CryptoKey | null,
  expected: CryptoKey,
): Promise<void> {
  expect(actual).not.toBeNull();
  if (actual) expect(await exportDEK(actual)).toBe(await exportDEK(expected));
}

beforeEach(() => {
  (SecureStore as unknown as { __clear: () => void }).__clear();
});

describe("resolveOwnedPlanDEK", () => {
  it("returns the key already on the device without asking the server", async () => {
    const fake = makeFakeKeysApi();
    const dek = await generateDEK();
    await storePlanDEK(dek, USER_ID, NEWER_PLAN);

    const resolved = await resolveOwnedPlanDEK({
      userId: USER_ID,
      planId: NEWER_PLAN,
      isOldestOwnedPlan: false,
      keys: apiOf(fake),
      content: NOTHING_ENCRYPTED,
    });

    await expectSameDEK(resolved, dek);
    expect(fake.calls).toEqual([]);
  });

  it("unwraps the server copy made for this device and keeps it", async () => {
    const fake = makeFakeKeysApi();
    const keyPair = await registerThisDevice(fake);
    const dek = await generateDEK();
    fake.addDek(NEWER_PLAN, 1, await wrapDEK(dek, keyPair.publicKey));

    const resolved = await resolveOwnedPlanDEK({
      userId: USER_ID,
      planId: NEWER_PLAN,
      isOldestOwnedPlan: false,
      keys: apiOf(fake),
      content: NOTHING_ENCRYPTED,
    });

    await expectSameDEK(resolved, dek);
    await expectSameDEK(await getPlanDEK(USER_ID, NEWER_PLAN), dek);
  });

  it("ignores copies made for other devices", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    const otherDevice = await generateKeyPair();
    fake.addKey(await exportPublicKey(otherDevice.publicKey));
    fake.addDek(
      NEWER_PLAN,
      2,
      await wrapDEK(await generateDEK(), otherDevice.publicKey),
    );

    const resolved = await resolveOwnedPlanDEK({
      userId: USER_ID,
      planId: NEWER_PLAN,
      isOldestOwnedPlan: false,
      keys: apiOf(fake),
      content: NOTHING_ENCRYPTED,
    });

    expect(resolved).toBeNull();
  });

  describe("the key an older app version stored", () => {
    it("is adopted for the oldest plan on a device the server doesn't know", async () => {
      const fake = makeFakeKeysApi();
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: NOTHING_ENCRYPTED,
      });

      await expectSameDEK(resolved, legacyDEK);
      await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), legacyDEK);
    });

    it("is never used for a plan that isn't the oldest", async () => {
      const fake = makeFakeKeysApi();
      await storeDEK(await generateDEK(), USER_ID);

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: NEWER_PLAN,
        isOldestOwnedPlan: false,
        keys: apiOf(fake),
        content: NOTHING_ENCRYPTED,
      });

      expect(resolved).toBeNull();
      expect(await getPlanDEK(USER_ID, NEWER_PLAN)).toBeNull();
    });

    it("is adopted when an older app version's recovery document left the plan with no device copy", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      // What the server holds after that version saved a recovery document.
      fake.addDek(OLDEST_PLAN, 1, "recovery-blob", "recovery");

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: NOTHING_ENCRYPTED,
      });

      await expectSameDEK(resolved, legacyDEK);
      await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), legacyDEK);
      expect(await getLegacyDEKPlanId(USER_ID)).toBe(OLDEST_PLAN);
    });

    it("is adopted when the server knows this device and holds no copy at all", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: NOTHING_ENCRYPTED,
      });

      await expectSameDEK(resolved, legacyDEK);
    });

    it("is adopted on the second device to upgrade when it opens what the plan holds", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      await addUpgradedTablet(fake, legacyDEK);

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: await planContentEncryptedWith(legacyDEK),
      });

      await expectSameDEK(resolved, legacyDEK);
      await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), legacyDEK);
    });

    it("is not adopted when another device has a copy and the key doesn't open what the plan holds", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      await storeDEK(await generateDEK(), USER_ID);
      const planDEK = await generateDEK();
      await addUpgradedTablet(fake, planDEK);

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: await planContentEncryptedWith(planDEK),
      });

      expect(resolved).toBeNull();
      expect(await getPlanDEK(USER_ID, OLDEST_PLAN)).toBeNull();
    });

    it("is not adopted when another device has a copy and the plan holds nothing to check the key against", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      await addUpgradedTablet(fake, legacyDEK);

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: await planContentEncryptedWith(null),
      });

      expect(resolved).toBeNull();
    });

    it("throws when the plan's data can't be read, so the plan isn't treated as locked", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      await addUpgradedTablet(fake, legacyDEK);
      const content = await planContentEncryptedWith(legacyDEK);
      content.entries.listAll = async () => {
        throw new Error("Network request failed");
      };

      await expect(
        resolveOwnedPlanDEK({
          userId: USER_ID,
          planId: OLDEST_PLAN,
          isOldestOwnedPlan: true,
          keys: apiOf(fake),
          content,
        }),
      ).rejects.toThrow("Network request failed");
      expect(await getPlanDEK(USER_ID, OLDEST_PLAN)).toBeNull();
    });

    it("is kept over a different server copy when both open something the plan holds, and that copy is replaced", async () => {
      const fake = makeFakeKeysApi();
      const keyPair = await registerThisDevice(fake);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      // Someone signed in to the account stored a copy of a key of their
      // own for this device, and added an item encrypted with it.
      const plantedDEK = await generateDEK();
      fake.addDek(OLDEST_PLAN, 1, await wrapDEK(plantedDEK, keyPair.publicKey));

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: await planContentEncryptedWith(plantedDEK, legacyDEK),
      });

      await expectSameDEK(resolved, legacyDEK);
      await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), legacyDEK);
      await expectSameDEK(
        await unwrapDEK(fake.dekRecords[0].encryptedDek, keyPair.privateKey),
        legacyDEK,
      );
    });

    it("is kept when replacing the wrong server copy fails", async () => {
      const fake = makeFakeKeysApi();
      const keyPair = await registerThisDevice(fake);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      fake.addDek(
        OLDEST_PLAN,
        1,
        await wrapDEK(await generateDEK(), keyPair.publicKey),
      );
      const keys = {
        ...apiOf(fake),
        storeDek: async () => {
          throw new Error("Network request failed");
        },
      };

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys,
        content: await planContentEncryptedWith(legacyDEK),
      });

      await expectSameDEK(resolved, legacyDEK);
      await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), legacyDEK);
    });

    it("is matched to the server copy without reading the plan's data when both are the same key", async () => {
      const fake = makeFakeKeysApi();
      const keyPair = await registerThisDevice(fake);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      fake.addDek(OLDEST_PLAN, 1, await wrapDEK(legacyDEK, keyPair.publicKey));
      const listAll = jest.fn(async () => {
        throw new Error("Network request failed");
      });
      const content = {
        entries: { listAll },
        wishes: { listAll },
        messages: { listAll },
      } as unknown as PlanContentApi;

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content,
      });

      await expectSameDEK(resolved, legacyDEK);
      expect(listAll).not.toHaveBeenCalled();
      expect(fake.calls).not.toContain("storeDek");
    });

    it("throws when it differs from the server copy and the plan's data can't be read", async () => {
      const fake = makeFakeKeysApi();
      const keyPair = await registerThisDevice(fake);
      await storeDEK(await generateDEK(), USER_ID);
      fake.addDek(
        OLDEST_PLAN,
        1,
        await wrapDEK(await generateDEK(), keyPair.publicKey),
      );
      const content = await planContentEncryptedWith();
      content.messages.listAll = async () => {
        throw new Error("Network request failed");
      };

      await expect(
        resolveOwnedPlanDEK({
          userId: USER_ID,
          planId: OLDEST_PLAN,
          isOldestOwnedPlan: true,
          keys: apiOf(fake),
          content,
        }),
      ).rejects.toThrow("Network request failed");
      expect(await getPlanDEK(USER_ID, OLDEST_PLAN)).toBeNull();
      expect(fake.calls).not.toContain("storeDek");
    });

    it("is adopted when this device's own server copy can't be read and the plan holds nothing to check, and that copy is left alone", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      fake.addDek(OLDEST_PLAN, 1, "not a wrapped key");

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: NOTHING_ENCRYPTED,
      });

      await expectSameDEK(resolved, legacyDEK);
      expect(fake.calls).not.toContain("storeDek");
    });

    it("replaces this device's own server copy when it can't be read and the key opens what the plan holds", async () => {
      const fake = makeFakeKeysApi();
      const keyPair = await registerThisDevice(fake);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      fake.addDek(OLDEST_PLAN, 1, "not a wrapped key");

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: await planContentEncryptedWith(legacyDEK),
      });

      await expectSameDEK(resolved, legacyDEK);
      expect(fake.dekRecords).toHaveLength(1);
      await expectSameDEK(
        await unwrapDEK(fake.dekRecords[0].encryptedDek, keyPair.privateKey),
        legacyDEK,
      );
    });

    it("is not adopted on a device the server no longer lists when another device has a copy and the plan holds nothing to check", async () => {
      const fake = makeFakeKeysApi();
      // This device has a key pair the server has no record of.
      const keyPair = await generateKeyPair();
      await storePrivateKey(keyPair.privateKey, USER_ID);
      await storeKeyVersion(7, USER_ID);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      await addUpgradedTablet(fake, legacyDEK);

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: NOTHING_ENCRYPTED,
      });

      expect(resolved).toBeNull();
      expect(await getPlanDEK(USER_ID, OLDEST_PLAN)).toBeNull();
    });

    it("is not adopted on a device with no key pair when another device has a copy and the plan holds nothing to check", async () => {
      const fake = makeFakeKeysApi();
      // An older app version left only the DEK: no key pair, no key version.
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      await addUpgradedTablet(fake, legacyDEK);

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: NOTHING_ENCRYPTED,
      });

      expect(resolved).toBeNull();
      expect(await getPlanDEK(USER_ID, OLDEST_PLAN)).toBeNull();
    });

    it("is adopted on a device with no key pair when another device has a copy and the key opens what the plan holds", async () => {
      const fake = makeFakeKeysApi();
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      await addUpgradedTablet(fake, legacyDEK);

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: await planContentEncryptedWith(legacyDEK),
      });

      await expectSameDEK(resolved, legacyDEK);
    });

    it("is adopted on a device the server no longer lists when it opens what the plan holds", async () => {
      const fake = makeFakeKeysApi();
      const keyPair = await generateKeyPair();
      await storePrivateKey(keyPair.privateKey, USER_ID);
      await storeKeyVersion(7, USER_ID);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      await addUpgradedTablet(fake, legacyDEK);

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: await planContentEncryptedWith(legacyDEK),
      });

      await expectSameDEK(resolved, legacyDEK);
    });

    it("is not adopted on a device whose key the server has deactivated", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      fake.keyRecords[0].isActive = false;
      await storeDEK(await generateDEK(), USER_ID);
      fake.addDek(OLDEST_PLAN, 1, "recovery-blob", "recovery");

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: NOTHING_ENCRYPTED,
      });

      expect(resolved).toBeNull();
    });

    it("is never adopted for a second plan once matched to one", async () => {
      const fake = makeFakeKeysApi();
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);

      // First matched to the plan that was the oldest at the time.
      await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: NOTHING_ENCRYPTED,
      });

      // That plan is later deleted and another becomes the oldest.
      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: NEWER_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: NOTHING_ENCRYPTED,
      });

      expect(resolved).toBeNull();
    });

    it("is matched to the oldest plan when the server copy unlocks it", async () => {
      const fake = makeFakeKeysApi();
      const keyPair = await registerThisDevice(fake);
      const dek = await generateDEK();
      fake.addDek(OLDEST_PLAN, 1, await wrapDEK(dek, keyPair.publicKey));
      await storeDEK(dek, USER_ID);

      await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: NOTHING_ENCRYPTED,
      });

      expect(await getLegacyDEKPlanId(USER_ID)).toBe(OLDEST_PLAN);
    });

    it("is kept over a different server copy when it opens what the plan holds, and that copy is replaced", async () => {
      const fake = makeFakeKeysApi();
      const keyPair = await registerThisDevice(fake);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      // Someone signed in to the account stored a copy of a key of their
      // own for this device.
      fake.addDek(
        OLDEST_PLAN,
        1,
        await wrapDEK(await generateDEK(), keyPair.publicKey),
      );

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: await planContentEncryptedWith(legacyDEK),
      });

      await expectSameDEK(resolved, legacyDEK);
      await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), legacyDEK);
      expect(fake.dekRecords).toHaveLength(1);
      await expectSameDEK(
        await unwrapDEK(fake.dekRecords[0].encryptedDek, keyPair.privateKey),
        legacyDEK,
      );
    });

    it("is kept over a different server copy when the plan holds nothing to check, and that copy is left alone", async () => {
      const fake = makeFakeKeysApi();
      const keyPair = await registerThisDevice(fake);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      const serverDEK = await generateDEK();
      fake.addDek(OLDEST_PLAN, 1, await wrapDEK(serverDEK, keyPair.publicKey));

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: NOTHING_ENCRYPTED,
      });

      await expectSameDEK(resolved, legacyDEK);
      expect(fake.calls).not.toContain("storeDek");
    });

    it("gives way to the server copy when only that copy opens what the plan holds", async () => {
      const fake = makeFakeKeysApi();
      const keyPair = await registerThisDevice(fake);
      await storeDEK(await generateDEK(), USER_ID);
      const serverDEK = await generateDEK();
      fake.addDek(OLDEST_PLAN, 1, await wrapDEK(serverDEK, keyPair.publicKey));

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: await planContentEncryptedWith(serverDEK),
      });

      await expectSameDEK(resolved, serverDEK);
      expect(fake.calls).not.toContain("storeDek");
    });

    it("leaves the plan locked when neither it nor the server copy opens what the plan holds", async () => {
      const fake = makeFakeKeysApi();
      const keyPair = await registerThisDevice(fake);
      await storeDEK(await generateDEK(), USER_ID);
      fake.addDek(
        OLDEST_PLAN,
        1,
        await wrapDEK(await generateDEK(), keyPair.publicKey),
      );

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: await planContentEncryptedWith(await generateDEK()),
      });

      expect(resolved).toBeNull();
      expect(await getPlanDEK(USER_ID, OLDEST_PLAN)).toBeNull();
    });

    it("is not adopted when it opens nothing the plan holds, even with no device copy on the server", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      await storeDEK(await generateDEK(), USER_ID);

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: await planContentEncryptedWith(await generateDEK()),
      });

      expect(resolved).toBeNull();
      expect(await getPlanDEK(USER_ID, OLDEST_PLAN)).toBeNull();
      expect(await getLegacyDEKPlanId(USER_ID)).toBeNull();
    });

    it("is adopted on the second device to upgrade when the plan's first item was encrypted with another key", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      await addUpgradedTablet(fake, legacyDEK);

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: await planContentEncryptedWith(
          await generateDEK(),
          null,
          legacyDEK,
        ),
      });

      await expectSameDEK(resolved, legacyDEK);
    });
  });

  it("doesn't keep a server copy that opens nothing the plan holds", async () => {
    const fake = makeFakeKeysApi();
    const keyPair = await registerThisDevice(fake);
    // Someone signed in to the account stored a copy of a key of their own
    // for this device.
    fake.addDek(
      NEWER_PLAN,
      1,
      await wrapDEK(await generateDEK(), keyPair.publicKey),
    );

    const resolved = await resolveOwnedPlanDEK({
      userId: USER_ID,
      planId: NEWER_PLAN,
      isOldestOwnedPlan: false,
      keys: apiOf(fake),
      content: await planContentEncryptedWith(await generateDEK()),
    });

    expect(resolved).toBeNull();
    expect(await getPlanDEK(USER_ID, NEWER_PLAN)).toBeNull();
  });

  it("keeps a server copy that opens what the plan holds", async () => {
    const fake = makeFakeKeysApi();
    const keyPair = await registerThisDevice(fake);
    const dek = await generateDEK();
    fake.addDek(NEWER_PLAN, 1, await wrapDEK(dek, keyPair.publicKey));

    const resolved = await resolveOwnedPlanDEK({
      userId: USER_ID,
      planId: NEWER_PLAN,
      isOldestOwnedPlan: false,
      keys: apiOf(fake),
      content: await planContentEncryptedWith(dek),
    });

    await expectSameDEK(resolved, dek);
  });

  it("keeps a server copy that opens an entry or a message", async () => {
    for (const kind of ["entries", "messages"] as const) {
      (SecureStore as unknown as { __clear: () => void }).__clear();
      const fake = makeFakeKeysApi();
      const keyPair = await registerThisDevice(fake);
      const dek = await generateDEK();
      fake.addDek(NEWER_PLAN, 1, await wrapDEK(dek, keyPair.publicKey));
      const item = {
        metadata: {
          isEncrypted: true,
          encrypted: await encryptString("{}", dek),
        },
      };
      // The plan's wishes are under another key, so only this item shows
      // the key is the plan's.
      const content = await planContentEncryptedWith(await generateDEK());
      content[kind].listAll = (async () => [
        item,
      ]) as unknown as PlanContentApi[typeof kind]["listAll"];

      const resolved = await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: NEWER_PLAN,
        isOldestOwnedPlan: false,
        keys: apiOf(fake),
        content,
      });

      await expectSameDEK(resolved, dek);
    }
  });

  it("keeps a server copy when the plan's only encrypted item isn't in the app's format", async () => {
    const fake = makeFakeKeysApi();
    const keyPair = await registerThisDevice(fake);
    const dek = await generateDEK();
    fake.addDek(NEWER_PLAN, 1, await wrapDEK(dek, keyPair.publicKey));
    const content = {
      entries: {
        listAll: async () => [
          { metadata: { isEncrypted: true, encrypted: "not a payload" } },
          { metadata: { isEncrypted: true, encrypted: { ct: 5 } } },
        ],
      },
      wishes: { listAll: async () => [] },
      messages: { listAll: async () => [] },
    } as unknown as PlanContentApi;

    const resolved = await resolveOwnedPlanDEK({
      userId: USER_ID,
      planId: NEWER_PLAN,
      isOldestOwnedPlan: false,
      keys: apiOf(fake),
      content,
    });

    await expectSameDEK(resolved, dek);
  });

  it("doesn't keep a server copy when the plan's data can't be read, and throws so the plan isn't treated as locked", async () => {
    const fake = makeFakeKeysApi();
    const keyPair = await registerThisDevice(fake);
    fake.addDek(
      NEWER_PLAN,
      1,
      await wrapDEK(await generateDEK(), keyPair.publicKey),
    );
    const content = await planContentEncryptedWith();
    content.wishes.listAll = async () => {
      throw new Error("Network request failed");
    };

    await expect(
      resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: NEWER_PLAN,
        isOldestOwnedPlan: false,
        keys: apiOf(fake),
        content,
      }),
    ).rejects.toThrow("Network request failed");
    expect(await getPlanDEK(USER_ID, NEWER_PLAN)).toBeNull();
  });

  it("leaves the plan locked when this device's server copy can't be read and it has no other key", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    fake.addDek(NEWER_PLAN, 1, "not a wrapped key");

    const resolved = await resolveOwnedPlanDEK({
      userId: USER_ID,
      planId: NEWER_PLAN,
      isOldestOwnedPlan: false,
      keys: apiOf(fake),
      content: NOTHING_ENCRYPTED,
    });

    expect(resolved).toBeNull();
    expect(fake.calls).not.toContain("storeDek");
  });

  it("throws when the server can't be reached, so the plan isn't treated as locked", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    const keys = {
      ...apiOf(fake),
      getMyDeks: async () => {
        throw new Error("Network request failed");
      },
    };

    await expect(
      resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: NEWER_PLAN,
        isOldestOwnedPlan: false,
        keys,
        content: NOTHING_ENCRYPTED,
      }),
    ).rejects.toThrow("Network request failed");
  });
});

describe("isDEKRuledOutByPlanData", () => {
  it("rules out a key that opens none of the plan's encrypted items", async () => {
    const content = await planContentEncryptedWith(await generateDEK());

    expect(
      await isDEKRuledOutByPlanData(await generateDEK(), NEWER_PLAN, content),
    ).toBe(true);
  });

  it("doesn't rule out a key that opens one item among others it can't", async () => {
    const dek = await generateDEK();
    const content = await planContentEncryptedWith(await generateDEK(), dek);

    expect(await isDEKRuledOutByPlanData(dek, NEWER_PLAN, content)).toBe(false);
  });

  it("doesn't rule out a key when the plan holds nothing encrypted", async () => {
    expect(
      await isDEKRuledOutByPlanData(
        await generateDEK(),
        NEWER_PLAN,
        await planContentEncryptedWith(null),
      ),
    ).toBe(false);
  });

  it("throws when the plan's data can't be read", async () => {
    const content = await planContentEncryptedWith();
    content.entries.listAll = async () => {
      throw new Error("Network request failed");
    };

    await expect(
      isDEKRuledOutByPlanData(await generateDEK(), NEWER_PLAN, content),
    ).rejects.toThrow("Network request failed");
  });
});

describe("prepareNewPlanDEK", () => {
  it("returns nothing for an account with no device keys", async () => {
    const fake = makeFakeKeysApi();
    expect(await prepareNewPlanDEK(USER_ID, apiOf(fake))).toBeNull();
    expect(fake.calls).not.toContain("registerKey");
  });

  it("registers this device first when only other devices have keys", async () => {
    const fake = makeFakeKeysApi();
    const otherDevice = await generateKeyPair();
    fake.addKey(await exportPublicKey(otherDevice.publicKey));

    const prepared = await prepareNewPlanDEK(USER_ID, apiOf(fake));

    expect(fake.calls).toContain("registerKey");
    expect(await getKeyVersion(USER_ID)).toBe(2);
    // Only this device's key; the other device's key gets no copy.
    expect(prepared?.copies.map((copy) => copy.keyVersion)).toEqual([2]);
  });

  it("refuses on a device whose key the server deactivated", async () => {
    const fake = makeFakeKeysApi();
    const otherDevice = await generateKeyPair();
    fake.addKey(await exportPublicKey(otherDevice.publicKey));
    await registerThisDevice(fake);
    fake.keyRecords[1].isActive = false;

    await expect(
      prepareNewPlanDEK(USER_ID, apiOf(fake)),
    ).rejects.toBeInstanceOf(DeviceKeyRevokedError);
    expect(fake.keyRecords).toHaveLength(2);
  });

  it("wraps the new key for this device only, whatever other keys the server lists", async () => {
    const fake = makeFakeKeysApi();
    const thisDevice = await registerThisDevice(fake);
    const phone = await generateKeyPair();
    // A key anyone signed in to the account could have registered.
    const unproven = await generateKeyPair();
    fake.addKey(await exportPublicKey(phone.publicKey));
    fake.addKey(await exportPublicKey(unproven.publicKey));

    const prepared = await prepareNewPlanDEK(USER_ID, apiOf(fake));

    expect(prepared).not.toBeNull();
    if (!prepared) return;
    expect(prepared.copies.map((copy) => copy.keyVersion)).toEqual([1]);
    await expectSameDEK(
      await unwrapDEK(prepared.copies[0].encryptedDek, thisDevice.privateKey),
      prepared.dek,
    );
    await expect(
      unwrapDEK(prepared.copies[0].encryptedDek, unproven.privateKey),
    ).rejects.toBeDefined();
  });

  it("never wraps with a public key the server lists when that key isn't this device's", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    // The server's record at this device's key version holds another key
    // (the device's key was deleted and the version given out again).
    const other = await generateKeyPair();
    fake.keyRecords[0].publicKey = await exportPublicKey(other.publicKey);

    const prepared = await prepareNewPlanDEK(USER_ID, apiOf(fake));

    // The device registers a key of its own and wraps for that one.
    if (!prepared) throw new Error("expected a prepared key");
    expect(prepared.copies.map((copy) => copy.keyVersion)).toEqual([2]);
    const privateKey = await getPrivateKey(USER_ID);
    if (!privateKey) throw new Error("expected a private key");
    await expectSameDEK(
      await unwrapDEK(prepared.copies[0].encryptedDek, privateKey),
      prepared.dek,
    );
    await expect(
      unwrapDEK(prepared.copies[0].encryptedDek, other.privateKey),
    ).rejects.toBeDefined();
  });
});

describe("setUpPlanEncryption", () => {
  it("registers the account's first key together with the plan's key", async () => {
    const fake = makeFakeKeysApi();

    const dek = await setUpPlanEncryption({
      userId: USER_ID,
      planId: OLDEST_PLAN,
      keys: apiOf(fake),
    });

    expect(fake.calls).toContain("setup");
    expect(fake.calls).not.toContain("registerKey");
    expect(fake.calls).not.toContain("storeDek");
    expect(await getKeyVersion(USER_ID)).toBe(1);
    expect(fake.e2eeEnabledPlans).toEqual([OLDEST_PLAN]);
    await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), dek);

    // The copy the server holds opens with this device's private key.
    const privateKey = await getPrivateKey(USER_ID);
    expect(privateKey).not.toBeNull();
    if (!privateKey) return;
    await expectSameDEK(
      await unwrapDEK(fake.dekRecords[0].encryptedDek, privateKey),
      dek,
    );
  });

  it("sets up a plan with no key on a device the server already knows, with a copy for this device only", async () => {
    const fake = makeFakeKeysApi();
    const thisDevice = await registerThisDevice(fake);
    const tablet = await generateKeyPair();
    fake.addKey(await exportPublicKey(tablet.publicKey));

    const dek = await setUpPlanEncryption({
      userId: USER_ID,
      planId: NEWER_PLAN,
      keys: apiOf(fake),
    });

    expect(fake.calls).not.toContain("registerKey");
    expect(fake.keyRecords).toHaveLength(2);
    // The tablet gets the plan's key by linking or recovery, not from here.
    expect(fake.dekRecords.map((record) => record.keyVersion)).toEqual([1]);
    await expectSameDEK(
      await unwrapDEK(fake.dekRecords[0].encryptedDek, thisDevice.privateKey),
      dek,
    );
    expect(fake.e2eeEnabledPlans).toEqual([NEWER_PLAN]);
  });

  it("gives this device a key of its own when the account has other devices and the plan has no key", async () => {
    const fake = makeFakeKeysApi();
    const otherDevice = await generateKeyPair();
    fake.addKey(await exportPublicKey(otherDevice.publicKey));

    await setUpPlanEncryption({
      userId: USER_ID,
      planId: NEWER_PLAN,
      keys: apiOf(fake),
    });

    expect(await getKeyVersion(USER_ID)).toBe(2);
    expect(fake.dekRecords.map((record) => record.keyVersion)).toEqual([2]);
  });

  it("uploads a key the device already holds instead of making a new one", async () => {
    const fake = makeFakeKeysApi();
    const existingDEK = await generateDEK();

    const dek = await setUpPlanEncryption({
      userId: USER_ID,
      planId: OLDEST_PLAN,
      keys: apiOf(fake),
      existingDEK,
    });

    await expectSameDEK(dek, existingDEK);
  });

  it("keeps the key on the device when the upload fails", async () => {
    const fake = makeFakeKeysApi();
    const keys = {
      ...apiOf(fake),
      setup: async () => {
        throw new Error("Network request failed");
      },
    };

    await expect(
      setUpPlanEncryption({ userId: USER_ID, planId: OLDEST_PLAN, keys }),
    ).rejects.toThrow("Network request failed");
    expect(await getPlanDEK(USER_ID, OLDEST_PLAN)).not.toBeNull();
  });

  describe("when the server's copy for this device isn't the key the device holds", () => {
    /**
     * This device is registered and holds `heldDEK` for the plan, while the
     * server's copy for its key wraps a different DEK.
     * @returns this device's key pair and the DEK in the server's copy
     */
    async function holdADifferentKeyThanTheServer(
      fake: FakeKeys,
      heldDEK: CryptoKey,
    ) {
      const thisDevice = await registerThisDevice(fake);
      const serverDEK = await generateDEK();
      fake.addDek(
        OLDEST_PLAN,
        1,
        await wrapDEK(serverDEK, thisDevice.publicKey),
      );
      await storePlanDEK(heldDEK, USER_ID, OLDEST_PLAN);
      return { thisDevice, serverDEK };
    }

    it("keeps the device's key when it opens the plan's data, and replaces the server's copy", async () => {
      const fake = makeFakeKeysApi();
      const heldDEK = await generateDEK();
      const { thisDevice } = await holdADifferentKeyThanTheServer(
        fake,
        heldDEK,
      );

      const dek = await setUpPlanEncryption({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        keys: apiOf(fake),
        existingDEK: heldDEK,
        content: await planContentEncryptedWith(heldDEK),
      });

      await expectSameDEK(dek, heldDEK);
      await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), heldDEK);
      expect(fake.dekRecords).toHaveLength(1);
      await expectSameDEK(
        await unwrapDEK(fake.dekRecords[0].encryptedDek, thisDevice.privateKey),
        heldDEK,
      );
      expect(fake.e2eeEnabledPlans).toEqual([OLDEST_PLAN]);
    });

    it("takes the server's copy when the plan's data opens with it and not with the device's key", async () => {
      const fake = makeFakeKeysApi();
      const heldDEK = await generateDEK();
      const { serverDEK } = await holdADifferentKeyThanTheServer(fake, heldDEK);

      const dek = await setUpPlanEncryption({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        keys: apiOf(fake),
        existingDEK: heldDEK,
        content: await planContentEncryptedWith(serverDEK),
      });

      await expectSameDEK(dek, serverDEK);
      await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), serverDEK);
      expect(fake.calls).not.toContain("storeDek");
    });

    it("takes the server's copy when the plan holds nothing to check the device's key against", async () => {
      const fake = makeFakeKeysApi();
      const heldDEK = await generateDEK();
      const { serverDEK } = await holdADifferentKeyThanTheServer(fake, heldDEK);

      const dek = await setUpPlanEncryption({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        keys: apiOf(fake),
        existingDEK: heldDEK,
        content: NOTHING_ENCRYPTED,
      });

      await expectSameDEK(dek, serverDEK);
      expect(fake.calls).not.toContain("storeDek");
    });

    it("takes the server's copy when the caller gives no plan data", async () => {
      const fake = makeFakeKeysApi();
      const heldDEK = await generateDEK();
      const { serverDEK } = await holdADifferentKeyThanTheServer(fake, heldDEK);

      const dek = await setUpPlanEncryption({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        keys: apiOf(fake),
        existingDEK: heldDEK,
      });

      await expectSameDEK(dek, serverDEK);
    });

    it("fails and changes nothing when the plan's data can't be read", async () => {
      const fake = makeFakeKeysApi();
      const heldDEK = await generateDEK();
      const { thisDevice, serverDEK } = await holdADifferentKeyThanTheServer(
        fake,
        heldDEK,
      );
      const content = await planContentEncryptedWith(heldDEK);
      content.wishes.listAll = async () => {
        throw new Error("Network request failed");
      };

      await expect(
        setUpPlanEncryption({
          userId: USER_ID,
          planId: OLDEST_PLAN,
          keys: apiOf(fake),
          existingDEK: heldDEK,
          content,
        }),
      ).rejects.toThrow("Network request failed");

      await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), heldDEK);
      await expectSameDEK(
        await unwrapDEK(fake.dekRecords[0].encryptedDek, thisDevice.privateKey),
        serverDEK,
      );
    });

    it("reads no plan data when the server's copy is the key the device holds", async () => {
      const fake = makeFakeKeysApi();
      const thisDevice = await registerThisDevice(fake);
      const heldDEK = await generateDEK();
      fake.addDek(OLDEST_PLAN, 1, await wrapDEK(heldDEK, thisDevice.publicKey));
      const listAll = jest.fn(async () => []);
      const content = {
        entries: { listAll },
        wishes: { listAll },
        messages: { listAll },
      } as unknown as PlanContentApi;

      const dek = await setUpPlanEncryption({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        keys: apiOf(fake),
        existingDEK: heldDEK,
        content,
      });

      await expectSameDEK(dek, heldDEK);
      expect(listAll).not.toHaveBeenCalled();
    });
  });

  describe("when another device set the plan up first", () => {
    /** A second device of the account that already set the plan up. */
    async function setUpOnAnotherDevice(fake: FakeKeys) {
      const phone = await generateKeyPair();
      const planDEK = await generateDEK();
      const phoneKey = fake.addKey(await exportPublicKey(phone.publicKey));
      fake.addDek(
        OLDEST_PLAN,
        phoneKey.keyVersion,
        await wrapDEK(planDEK, phone.publicKey),
      );
      return { phone, planDEK };
    }

    it("makes no key of its own and leaves the other device's copy alone", async () => {
      const fake = makeFakeKeysApi();
      const { phone, planDEK } = await setUpOnAnotherDevice(fake);

      await expect(
        setUpPlanEncryption({
          userId: USER_ID,
          planId: OLDEST_PLAN,
          keys: apiOf(fake),
        }),
      ).rejects.toBeInstanceOf(PlanKeyHeldElsewhereError);

      expect(await getPlanDEK(USER_ID, OLDEST_PLAN)).toBeNull();
      expect(fake.calls).not.toContain("storeDek");
      expect(fake.dekRecords).toHaveLength(1);
      await expectSameDEK(
        await unwrapDEK(fake.dekRecords[0].encryptedDek, phone.privateKey),
        planDEK,
      );
      // The plan now reads as one that needs recovery, not setup.
      expect(fake.e2eeEnabledPlans).toEqual([OLDEST_PLAN]);
    });

    it("drops a key this device made but never uploaded", async () => {
      const fake = makeFakeKeysApi();
      // This device's first upload failed, leaving its own DEK on it.
      const neverUploaded = await generateDEK();
      await storePlanDEK(neverUploaded, USER_ID, OLDEST_PLAN);
      await setUpOnAnotherDevice(fake);

      await expect(
        setUpPlanEncryption({
          userId: USER_ID,
          planId: OLDEST_PLAN,
          keys: apiOf(fake),
          existingDEK: neverUploaded,
        }),
      ).rejects.toBeInstanceOf(PlanKeyHeldElsewhereError);

      expect(await getPlanDEK(USER_ID, OLDEST_PLAN)).toBeNull();
      expect(fake.dekRecords).toHaveLength(1);
    });

    it("gives way when the server refuses the setup call", async () => {
      const fake = makeFakeKeysApi();
      // The other device finishes between this device's look and its call.
      const keys = {
        ...apiOf(fake),
        setup: async () => {
          throw new ApiClientError("Encryption already set up", 409);
        },
      };

      await expect(
        setUpPlanEncryption({ userId: USER_ID, planId: OLDEST_PLAN, keys }),
      ).rejects.toBeInstanceOf(PlanKeyHeldElsewhereError);
      expect(await getPlanDEK(USER_ID, OLDEST_PLAN)).toBeNull();
    });
  });

  it("takes the server's copy for this device when an earlier setup got through unseen", async () => {
    const fake = makeFakeKeysApi();
    // The first setup reached the server, but its answer never arrived:
    // the device has its key pair and a DEK, and no key version.
    const keyPair = await generateKeyPair();
    await storePrivateKey(keyPair.privateKey, USER_ID);
    await storePublicKey(keyPair.publicKey, USER_ID);
    const planDEK = await generateDEK();
    const record = fake.addKey(await exportPublicKey(keyPair.publicKey));
    fake.addDek(
      OLDEST_PLAN,
      record.keyVersion,
      await wrapDEK(planDEK, keyPair.publicKey),
    );
    await storePlanDEK(planDEK, USER_ID, OLDEST_PLAN);

    const dek = await setUpPlanEncryption({
      userId: USER_ID,
      planId: OLDEST_PLAN,
      keys: apiOf(fake),
      existingDEK: planDEK,
    });

    await expectSameDEK(dek, planDEK);
    expect(await getKeyVersion(USER_ID)).toBe(record.keyVersion);
    expect(fake.keyRecords).toHaveLength(1);
    expect(fake.calls).not.toContain("setup");
    expect(fake.calls).not.toContain("registerKey");
  });

  it("registers the key again and uploads its copy when the server lost this device's key record", async () => {
    const fake = makeFakeKeysApi();
    const keyPair = await generateKeyPair();
    await storePrivateKey(keyPair.privateKey, USER_ID);
    await storePublicKey(keyPair.publicKey, USER_ID);
    await storeKeyVersion(4, USER_ID);
    const planDEK = await generateDEK();
    await storePlanDEK(planDEK, USER_ID, OLDEST_PLAN);
    fake.e2eeEnabledPlans.push(OLDEST_PLAN);

    const dek = await setUpPlanEncryption({
      userId: USER_ID,
      planId: OLDEST_PLAN,
      keys: apiOf(fake),
      existingDEK: planDEK,
    });

    await expectSameDEK(dek, planDEK);
    expect(fake.calls).toContain("registerKey");
    expect(fake.calls).not.toContain("setup");
    expect(await getKeyVersion(USER_ID)).toBe(1);
    await expectSameDEK(
      await unwrapDEK(fake.dekRecords[0].encryptedDek, keyPair.privateKey),
      planDEK,
    );
  });

  it("doesn't register a new key on a device the server has deactivated", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    fake.keyRecords[0].isActive = false;

    await expect(
      setUpPlanEncryption({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        keys: apiOf(fake),
      }),
    ).rejects.toBeInstanceOf(DeviceKeyRevokedError);

    expect(fake.calls).not.toContain("registerKey");
    expect(fake.calls).not.toContain("setup");
    expect(await getPlanDEK(USER_ID, OLDEST_PLAN)).toBeNull();
  });
});

describe("uploadOwnDeviceCopy", () => {
  it("puts back this device's copy, and none for other devices, after an older version's recovery document", async () => {
    const fake = makeFakeKeysApi();
    const thisDevice = await registerThisDevice(fake);
    const tablet = await generateKeyPair();
    fake.addKey(await exportPublicKey(tablet.publicKey));
    const removed = await generateKeyPair();
    fake.addKey(await exportPublicKey(removed.publicKey), { isActive: false });
    fake.addDek(OLDEST_PLAN, 1, "recovery-blob", "recovery");
    const planDEK = await generateDEK();

    const uploaded = await uploadOwnDeviceCopy({
      userId: USER_ID,
      planId: OLDEST_PLAN,
      dek: planDEK,
      keys: apiOf(fake),
    });

    expect(uploaded).toBe(true);
    const deviceCopies = fake.dekRecords.filter(
      (record) => record.dekType === "device",
    );
    expect(deviceCopies.map((record) => record.keyVersion)).toEqual([1]);
    await expectSameDEK(
      await unwrapDEK(deviceCopies[0].encryptedDek, thisDevice.privateKey),
      planDEK,
    );
    // The recovery copy is untouched.
    expect(
      fake.dekRecords.filter((record) => record.dekType === "recovery"),
    ).toHaveLength(1);
  });

  it("puts back the copy of a device that was linked by an older app version", async () => {
    // The first device (key version 1) saved a recovery document on an older
    // version, which removed every device copy. This device was linked
    // after that: it kept the DEK and the private half of its key only.
    const fake = makeFakeKeysApi();
    const firstDevice = await generateKeyPair();
    fake.addKey(await exportPublicKey(firstDevice.publicKey));
    const thisDevice = await generateKeyPair();
    await storePrivateKey(thisDevice.privateKey, USER_ID);
    const record = fake.addKey(await exportPublicKey(thisDevice.publicKey));
    await storeKeyVersion(record.keyVersion, USER_ID);
    fake.addDek(OLDEST_PLAN, 1, "recovery-blob", "recovery");
    const legacyDEK = await generateDEK();
    await storeDEK(legacyDEK, USER_ID);

    // Upgrade: the device adopts its key for the plan, then uploads its copy.
    const adopted = await resolveOwnedPlanDEK({
      userId: USER_ID,
      planId: OLDEST_PLAN,
      isOldestOwnedPlan: true,
      keys: apiOf(fake),
      content: NOTHING_ENCRYPTED,
    });
    await expectSameDEK(adopted, legacyDEK);
    const uploaded = await uploadOwnDeviceCopy({
      userId: USER_ID,
      planId: OLDEST_PLAN,
      dek: adopted!,
      keys: apiOf(fake),
    });

    expect(uploaded).toBe(true);
    const deviceCopies = fake.dekRecords.filter(
      (copy) => copy.dekType === "device",
    );
    expect(deviceCopies.map((copy) => copy.keyVersion)).toEqual([2]);
    await expectSameDEK(
      await unwrapDEK(deviceCopies[0].encryptedDek, thisDevice.privateKey),
      legacyDEK,
    );
  });

  it("puts back the copy of the second device to upgrade", async () => {
    const fake = makeFakeKeysApi();
    const thisDevice = await registerThisDevice(fake);
    const legacyDEK = await generateDEK();
    await storeDEK(legacyDEK, USER_ID);
    await addUpgradedTablet(fake, legacyDEK);

    const adopted = await resolveOwnedPlanDEK({
      userId: USER_ID,
      planId: OLDEST_PLAN,
      isOldestOwnedPlan: true,
      keys: apiOf(fake),
      content: await planContentEncryptedWith(legacyDEK),
    });
    const uploaded = await uploadOwnDeviceCopy({
      userId: USER_ID,
      planId: OLDEST_PLAN,
      dek: adopted!,
      keys: apiOf(fake),
    });

    expect(uploaded).toBe(true);
    const ownCopy = fake.dekRecords.find(
      (copy) => copy.dekType === "device" && copy.keyVersion === 1,
    );
    await expectSameDEK(
      await unwrapDEK(ownCopy!.encryptedDek, thisDevice.privateKey),
      legacyDEK,
    );
    // The other device's copy is left as it was.
    expect(
      fake.dekRecords.filter((copy) => copy.dekType === "device"),
    ).toHaveLength(2);
  });

  it("gives nothing to a key that was registered without this device's say", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    fake.addDek(OLDEST_PLAN, 1, "this-device-copy");
    // Signed in to the account, someone registers a key and waits.
    const unproven = await generateKeyPair();
    fake.addKey(await exportPublicKey(unproven.publicKey));

    const uploaded = await uploadOwnDeviceCopy({
      userId: USER_ID,
      planId: OLDEST_PLAN,
      dek: await generateDEK(),
      keys: apiOf(fake),
    });

    expect(uploaded).toBe(false);
    expect(fake.calls).not.toContain("storeDek");
    expect(fake.dekRecords.map((record) => record.keyVersion)).toEqual([1]);
  });

  it("never replaces a copy the server already has", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    fake.addDek(OLDEST_PLAN, 1, "this-device-copy");

    const uploaded = await uploadOwnDeviceCopy({
      userId: USER_ID,
      planId: OLDEST_PLAN,
      dek: await generateDEK(),
      keys: apiOf(fake),
    });

    expect(uploaded).toBe(false);
    expect(fake.calls).not.toContain("storeDek");
    expect(fake.dekRecords.map((record) => record.encryptedDek)).toEqual([
      "this-device-copy",
    ]);
  });

  it("uploads nothing under a key version the server has given to another device", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    const other = await generateKeyPair();
    fake.keyRecords[0].publicKey = await exportPublicKey(other.publicKey);

    const uploaded = await uploadOwnDeviceCopy({
      userId: USER_ID,
      planId: OLDEST_PLAN,
      dek: await generateDEK(),
      keys: apiOf(fake),
    });

    expect(uploaded).toBe(false);
    expect(fake.dekRecords).toEqual([]);
  });

  it("uploads nothing when the server's record of this device's key can't be read", async () => {
    const fake = makeFakeKeysApi();
    // A device linked by an older app version: private half only.
    const keyPair = await generateKeyPair();
    await storePrivateKey(keyPair.privateKey, USER_ID);
    const record = fake.addKey("not a public key");
    await storeKeyVersion(record.keyVersion, USER_ID);

    const uploaded = await uploadOwnDeviceCopy({
      userId: USER_ID,
      planId: OLDEST_PLAN,
      dek: await generateDEK(),
      keys: apiOf(fake),
    });

    expect(uploaded).toBe(false);
    expect(fake.calls).not.toContain("storeDek");
  });

  it("does nothing on a device the server doesn't list as active", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    fake.keyRecords[0].isActive = false;

    const uploaded = await uploadOwnDeviceCopy({
      userId: USER_ID,
      planId: OLDEST_PLAN,
      dek: await generateDEK(),
      keys: apiOf(fake),
    });

    expect(uploaded).toBe(false);
    expect(fake.calls).not.toContain("storeDek");
  });
});

describe("prepareDeviceKeyForRecovery", () => {
  it("reuses this device's key when the server still lists it", async () => {
    const fake = makeFakeKeysApi();
    const keyPair = await registerThisDevice(fake);

    const prepared = await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake));
    const deviceKey = await prepared.register();

    expect(prepared.publicKeyB64).toBe(
      await exportPublicKey(keyPair.publicKey),
    );
    expect(deviceKey.keyVersion).toBe(1);
    expect(fake.calls).not.toContain("registerKey");
  });

  it("makes a new key pair, and keeps nothing until it is registered", async () => {
    const fake = makeFakeKeysApi();

    const prepared = await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake));
    expect(await getPrivateKey(USER_ID)).toBeNull();
    expect(fake.keyRecords).toHaveLength(0);

    const deviceKey = await prepared.register();
    expect(await getPrivateKey(USER_ID)).not.toBeNull();
    expect(await getKeyVersion(USER_ID)).toBe(deviceKey.keyVersion);
    expect(fake.keyRecords).toHaveLength(1);
  });

  it("reuses a key whose public half was never stored on the device", async () => {
    // Devices linked by app versions before 1.5.0 kept the private key only.
    const fake = makeFakeKeysApi();
    const keyPair = await generateKeyPair();
    await storePrivateKey(keyPair.privateKey, USER_ID);
    const record = fake.addKey(await exportPublicKey(keyPair.publicKey));
    await storeKeyVersion(record.keyVersion, USER_ID);

    const prepared = await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake));
    const deviceKey = await prepared.register();

    expect(deviceKey.keyVersion).toBe(1);
    expect(fake.calls).not.toContain("registerKey");
    expect(prepared.publicKeyB64).toBe(record.publicKey);
    // The public half is kept from now on.
    const storedPublicKey = await getPublicKey(USER_ID);
    expect(storedPublicKey).not.toBeNull();
    expect(await exportPublicKey(storedPublicKey!)).toBe(record.publicKey);
  });

  it("doesn't trust a server key record that doesn't pair with the private key", async () => {
    const fake = makeFakeKeysApi();
    const keyPair = await generateKeyPair();
    const someOtherKeyPair = await generateKeyPair();
    await storePrivateKey(keyPair.privateKey, USER_ID);
    const record = fake.addKey(
      await exportPublicKey(someOtherKeyPair.publicKey),
    );
    await storeKeyVersion(record.keyVersion, USER_ID);

    const prepared = await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake));
    const deviceKey = await prepared.register();

    expect(deviceKey.keyVersion).toBe(2);
    expect(prepared.publicKeyB64).not.toBe(record.publicKey);
  });

  it("replaces a key pair the server has deactivated, since recovery proves who the person is", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    fake.keyRecords[0].isActive = false;

    const prepared = await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake));
    const deviceKey = await prepared.register();

    expect(deviceKey.keyVersion).toBe(2);
  });

  it("retires a deactivated device's key from before 1.5.0 when the new key is registered, and not before", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    fake.keyRecords[0].isActive = false;
    const legacyDEK = await generateDEK();
    await storeDEK(legacyDEK, USER_ID);

    const prepared = await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake));
    // A recovery that finds nothing registers nothing and changes nothing.
    expect(await getLegacyDEKPlanId(USER_ID)).toBeNull();

    await prepared.register();

    // The device has an active key again, and still may not use the old
    // DEK: not for the oldest plan, whose data it opens.
    expect(
      await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: await planContentEncryptedWith(legacyDEK),
      }),
    ).toBeNull();
    expect(await getPlanDEK(USER_ID, OLDEST_PLAN)).toBeNull();
  });

  it("leaves the key from before 1.5.0 usable on a device that was never deactivated", async () => {
    // Upgraded from a version that stored the DEK but no device key.
    const fake = makeFakeKeysApi();
    const legacyDEK = await generateDEK();
    await storeDEK(legacyDEK, USER_ID);

    const prepared = await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake));
    await prepared.register();

    await expectSameDEK(
      await resolveOwnedPlanDEK({
        userId: USER_ID,
        planId: OLDEST_PLAN,
        isOldestOwnedPlan: true,
        keys: apiOf(fake),
        content: await planContentEncryptedWith(legacyDEK),
      }),
      legacyDEK,
    );
  });
});

describe("adoptRecoveredPlanDEK", () => {
  /** This device's registered key, as a recovery method would pass it. */
  async function deviceKeyOf(keyPair: CryptoKeyPair) {
    return {
      publicKey: keyPair.publicKey,
      publicKeyB64: await exportPublicKey(keyPair.publicKey),
      keyVersion: 1,
    };
  }

  it("stores a recovered key on a device that holds none for the plan, and uploads its copy", async () => {
    const fake = makeFakeKeysApi();
    const thisDevice = await registerThisDevice(fake);
    const recoveredDEK = await generateDEK();

    const outcome = await adoptRecoveredPlanDEK(recoveredDEK, {
      userId: USER_ID,
      planId: OLDEST_PLAN,
      deviceKey: await deviceKeyOf(thisDevice),
      keys: apiOf(fake),
      content: await planContentEncryptedWith(recoveredDEK),
    });

    expect(outcome).toBe("adopted");
    await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), recoveredDEK);
    expect(fake.dekRecords).toHaveLength(1);
    await expectSameDEK(
      await unwrapDEK(fake.dekRecords[0].encryptedDek, thisDevice.privateKey),
      recoveredDEK,
    );
  });

  it("keeps the device's own key when the recovered one differs and the plan's data opens with the device's", async () => {
    const fake = makeFakeKeysApi();
    const thisDevice = await registerThisDevice(fake);
    const heldDEK = await generateDEK();
    await storePlanDEK(heldDEK, USER_ID, OLDEST_PLAN);
    const recoveredDEK = await generateDEK();

    const outcome = await adoptRecoveredPlanDEK(recoveredDEK, {
      userId: USER_ID,
      planId: OLDEST_PLAN,
      deviceKey: await deviceKeyOf(thisDevice),
      keys: apiOf(fake),
      content: await planContentEncryptedWith(heldDEK),
    });

    expect(outcome).toBe("kept-own-key");
    await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), heldDEK);
    // The copy uploaded for this device is of the key it kept
    expect(fake.dekRecords).toHaveLength(1);
    await expectSameDEK(
      await unwrapDEK(fake.dekRecords[0].encryptedDek, thisDevice.privateKey),
      heldDEK,
    );
  });

  it("takes the recovered key when the plan's data opens with it and not with the device's", async () => {
    const fake = makeFakeKeysApi();
    const thisDevice = await registerThisDevice(fake);
    await storePlanDEK(await generateDEK(), USER_ID, OLDEST_PLAN);
    const recoveredDEK = await generateDEK();

    const outcome = await adoptRecoveredPlanDEK(recoveredDEK, {
      userId: USER_ID,
      planId: OLDEST_PLAN,
      deviceKey: await deviceKeyOf(thisDevice),
      keys: apiOf(fake),
      content: await planContentEncryptedWith(recoveredDEK),
    });

    expect(outcome).toBe("adopted");
    await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), recoveredDEK);
  });

  it("takes the recovered key when the plan holds nothing to check the device's key against", async () => {
    const fake = makeFakeKeysApi();
    const thisDevice = await registerThisDevice(fake);
    await storePlanDEK(await generateDEK(), USER_ID, OLDEST_PLAN);
    const recoveredDEK = await generateDEK();

    const outcome = await adoptRecoveredPlanDEK(recoveredDEK, {
      userId: USER_ID,
      planId: OLDEST_PLAN,
      deviceKey: await deviceKeyOf(thisDevice),
      keys: apiOf(fake),
      content: NOTHING_ENCRYPTED,
    });

    expect(outcome).toBe("adopted");
    await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), recoveredDEK);
  });

  it("doesn't read the plan's data when the recovered key is the one the device holds", async () => {
    const fake = makeFakeKeysApi();
    const thisDevice = await registerThisDevice(fake);
    const heldDEK = await generateDEK();
    await storePlanDEK(heldDEK, USER_ID, OLDEST_PLAN);
    const content = await planContentEncryptedWith(heldDEK);
    content.wishes.listAll = async () => {
      throw new Error("The plan's data should not be read");
    };

    const outcome = await adoptRecoveredPlanDEK(heldDEK, {
      userId: USER_ID,
      planId: OLDEST_PLAN,
      deviceKey: await deviceKeyOf(thisDevice),
      keys: apiOf(fake),
      content,
    });

    expect(outcome).toBe("adopted");
    expect(fake.dekRecords).toHaveLength(1);
  });

  it("fails and leaves the device's key in place when the plan's data can't be read", async () => {
    const fake = makeFakeKeysApi();
    const thisDevice = await registerThisDevice(fake);
    const heldDEK = await generateDEK();
    await storePlanDEK(heldDEK, USER_ID, OLDEST_PLAN);
    const content = await planContentEncryptedWith(heldDEK);
    content.wishes.listAll = async () => {
      throw new Error("Network request failed");
    };

    await expect(
      adoptRecoveredPlanDEK(await generateDEK(), {
        userId: USER_ID,
        planId: OLDEST_PLAN,
        deviceKey: await deviceKeyOf(thisDevice),
        keys: apiOf(fake),
        content,
      }),
    ).rejects.toThrow("Network request failed");

    await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), heldDEK);
    expect(fake.calls).not.toContain("storeDek");
  });

  it("counts the key as restored when only the upload of this device's copy failed", async () => {
    const fake = makeFakeKeysApi();
    const thisDevice = await registerThisDevice(fake);
    fake.api.storeDek = async () => {
      throw new Error("Network request failed");
    };
    const recoveredDEK = await generateDEK();

    const outcome = await adoptRecoveredPlanDEK(recoveredDEK, {
      userId: USER_ID,
      planId: OLDEST_PLAN,
      deviceKey: await deviceKeyOf(thisDevice),
      keys: apiOf(fake),
      content: NOTHING_ENCRYPTED,
    });

    // The plan opens on this device; the copy is uploaded when it is opened.
    expect(outcome).toBe("adopted");
    await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), recoveredDEK);
    expect(fake.dekRecords).toHaveLength(0);
  });
});

describe("keepRecoveredPlanDEKs", () => {
  /** Plan content that answers by plan id. */
  function contentByPlan(
    byPlan: Record<string, PlanContentApi>,
  ): PlanContentApi {
    const listOf =
      (kind: "entries" | "wishes" | "messages") => (planId: string) =>
        byPlan[planId][kind].listAll(planId);
    return {
      entries: { listAll: listOf("entries") },
      wishes: { listAll: listOf("wishes") },
      messages: { listAll: listOf("messages") },
    } as unknown as PlanContentApi;
  }

  it("keeps each plan's recovered key and says which plans those are", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    const oldestDEK = await generateDEK();
    const newerDEK = await generateDEK();

    const outcome = await keepRecoveredPlanDEKs(
      [
        { planId: OLDEST_PLAN, dek: oldestDEK },
        { planId: NEWER_PLAN, dek: newerDEK },
      ],
      {
        userId: USER_ID,
        oldestPlanId: OLDEST_PLAN,
        device: await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake)),
        keys: apiOf(fake),
        content: NOTHING_ENCRYPTED,
      },
    );

    expect(outcome).toEqual({
      adoptedPlanIds: [OLDEST_PLAN, NEWER_PLAN],
      keptOwnKeyPlanIds: [],
      failedPlanIds: [],
    });
    await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), oldestDEK);
    await expectSameDEK(await getPlanDEK(USER_ID, NEWER_PLAN), newerDEK);
  });

  it("reports a plan where the device kept its own key, apart from the plans it restored", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    const heldDEK = await generateDEK();
    await storePlanDEK(heldDEK, USER_ID, OLDEST_PLAN);
    const newerDEK = await generateDEK();

    const outcome = await keepRecoveredPlanDEKs(
      [
        { planId: OLDEST_PLAN, dek: await generateDEK() },
        { planId: NEWER_PLAN, dek: newerDEK },
      ],
      {
        userId: USER_ID,
        oldestPlanId: OLDEST_PLAN,
        device: await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake)),
        keys: apiOf(fake),
        content: contentByPlan({
          [OLDEST_PLAN]: await planContentEncryptedWith(heldDEK),
          [NEWER_PLAN]: await planContentEncryptedWith(newerDEK),
        }),
      },
    );

    expect(outcome).toEqual({
      adoptedPlanIds: [NEWER_PLAN],
      keptOwnKeyPlanIds: [OLDEST_PLAN],
      failedPlanIds: [],
    });
    await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), heldDEK);
  });

  it("still keeps the other plans when one plan's data can't be read", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    const heldDEK = await generateDEK();
    await storePlanDEK(heldDEK, USER_ID, OLDEST_PLAN);
    const unreadable = await planContentEncryptedWith(heldDEK);
    unreadable.wishes.listAll = async () => {
      throw new Error("Network request failed");
    };
    const newerDEK = await generateDEK();

    const outcome = await keepRecoveredPlanDEKs(
      [
        { planId: OLDEST_PLAN, dek: await generateDEK() },
        { planId: NEWER_PLAN, dek: newerDEK },
      ],
      {
        userId: USER_ID,
        oldestPlanId: OLDEST_PLAN,
        device: await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake)),
        keys: apiOf(fake),
        content: contentByPlan({
          [OLDEST_PLAN]: unreadable,
          [NEWER_PLAN]: NOTHING_ENCRYPTED,
        }),
      },
    );

    expect(outcome).toEqual({
      adoptedPlanIds: [NEWER_PLAN],
      keptOwnKeyPlanIds: [],
      failedPlanIds: [OLDEST_PLAN],
    });
    // The plan that failed keeps the key the device had.
    await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), heldDEK);
    await expectSameDEK(await getPlanDEK(USER_ID, NEWER_PLAN), newerDEK);
  });

  it("fails with the plan's error when no plan's key could be kept", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    const heldDEK = await generateDEK();
    await storePlanDEK(heldDEK, USER_ID, OLDEST_PLAN);
    const unreadable = await planContentEncryptedWith(heldDEK);
    unreadable.wishes.listAll = async () => {
      throw new Error("Network request failed");
    };

    await expect(
      keepRecoveredPlanDEKs(
        [{ planId: OLDEST_PLAN, dek: await generateDEK() }],
        {
          userId: USER_ID,
          oldestPlanId: OLDEST_PLAN,
          device: await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake)),
          keys: apiOf(fake),
          content: unreadable,
        },
      ),
    ).rejects.toThrow("Network request failed");
  });

  describe("on a device that still holds its key from before 1.5.0", () => {
    it("keeps that key for the oldest plan when the plan's data opens with it", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);

      const outcome = await keepRecoveredPlanDEKs(
        [{ planId: OLDEST_PLAN, dek: await generateDEK() }],
        {
          userId: USER_ID,
          oldestPlanId: OLDEST_PLAN,
          device: await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake)),
          keys: apiOf(fake),
          content: await planContentEncryptedWith(legacyDEK),
        },
      );

      expect(outcome).toEqual({
        adoptedPlanIds: [],
        keptOwnKeyPlanIds: [OLDEST_PLAN],
        failedPlanIds: [],
      });
      await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), legacyDEK);
      expect(await getLegacyDEKPlanId(USER_ID)).toBe(OLDEST_PLAN);
    });

    it("takes the recovered key when the plan's data opens with it and not with the old key", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      await storeDEK(await generateDEK(), USER_ID);
      const recoveredDEK = await generateDEK();

      const outcome = await keepRecoveredPlanDEKs(
        [{ planId: OLDEST_PLAN, dek: recoveredDEK }],
        {
          userId: USER_ID,
          oldestPlanId: OLDEST_PLAN,
          device: await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake)),
          keys: apiOf(fake),
          content: await planContentEncryptedWith(recoveredDEK),
        },
      );

      expect(outcome.adoptedPlanIds).toEqual([OLDEST_PLAN]);
      await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), recoveredDEK);
    });

    it("never uses that key for a plan that isn't the oldest", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      const recoveredDEK = await generateDEK();

      const outcome = await keepRecoveredPlanDEKs(
        [{ planId: NEWER_PLAN, dek: recoveredDEK }],
        {
          userId: USER_ID,
          oldestPlanId: OLDEST_PLAN,
          device: await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake)),
          keys: apiOf(fake),
          content: await planContentEncryptedWith(legacyDEK),
        },
      );

      expect(outcome.adoptedPlanIds).toEqual([NEWER_PLAN]);
      await expectSameDEK(await getPlanDEK(USER_ID, NEWER_PLAN), recoveredDEK);
      expect(await getPlanDEK(USER_ID, OLDEST_PLAN)).toBeNull();
    });

    it("doesn't give a deactivated device its old key back by registering a new one", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      fake.keyRecords[0].isActive = false;
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      const recoveredDEK = await generateDEK();

      const outcome = await keepRecoveredPlanDEKs(
        [{ planId: OLDEST_PLAN, dek: recoveredDEK }],
        {
          userId: USER_ID,
          oldestPlanId: OLDEST_PLAN,
          device: await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake)),
          keys: apiOf(fake),
          // The plan's data opens with the old key: it would win if the
          // device were allowed to use it.
          content: await planContentEncryptedWith(legacyDEK),
        },
      );

      expect(outcome.adoptedPlanIds).toEqual([OLDEST_PLAN]);
      await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), recoveredDEK);
      // The new key was registered only after the old one was ruled out.
      expect(fake.keyRecords).toHaveLength(2);
    });

    it("registers nothing when the old key can't be checked", async () => {
      const fake = makeFakeKeysApi();
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      const unreadable = await planContentEncryptedWith(legacyDEK);
      unreadable.wishes.listAll = async () => {
        throw new Error("Network request failed");
      };

      await expect(
        keepRecoveredPlanDEKs(
          [{ planId: OLDEST_PLAN, dek: await generateDEK() }],
          {
            userId: USER_ID,
            oldestPlanId: OLDEST_PLAN,
            device: await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake)),
            keys: apiOf(fake),
            content: unreadable,
          },
        ),
      ).rejects.toThrow("Network request failed");

      expect(fake.calls).not.toContain("registerKey");
      expect(await getPlanDEK(USER_ID, OLDEST_PLAN)).toBeNull();
    });

    it("leaves the oldest plan for another try and keeps the others when the old key can't be checked", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);
      const unreadable = await planContentEncryptedWith(legacyDEK);
      unreadable.wishes.listAll = async () => {
        throw new Error("Network request failed");
      };
      const newerDEK = await generateDEK();

      const outcome = await keepRecoveredPlanDEKs(
        [
          { planId: OLDEST_PLAN, dek: await generateDEK() },
          { planId: NEWER_PLAN, dek: newerDEK },
        ],
        {
          userId: USER_ID,
          oldestPlanId: OLDEST_PLAN,
          device: await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake)),
          keys: apiOf(fake),
          content: contentByPlan({
            [OLDEST_PLAN]: unreadable,
            [NEWER_PLAN]: NOTHING_ENCRYPTED,
          }),
        },
      );

      expect(outcome).toEqual({
        adoptedPlanIds: [NEWER_PLAN],
        keptOwnKeyPlanIds: [],
        failedPlanIds: [OLDEST_PLAN],
      });
      // No recovered key took the place of the old one, which is still
      // there for the next try.
      expect(await getPlanDEK(USER_ID, OLDEST_PLAN)).toBeNull();
      expect(await getLegacyDEKPlanId(USER_ID)).toBeNull();
      await expectSameDEK(await getPlanDEK(USER_ID, NEWER_PLAN), newerDEK);
    });

    it("doesn't settle an old key that was retired: the recovered key is taken as it comes", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      await storeDEK(await generateDEK(), USER_ID);
      await retireLegacyDEK(USER_ID);
      const recoveredDEK = await generateDEK();

      const outcome = await keepRecoveredPlanDEKs(
        [{ planId: OLDEST_PLAN, dek: recoveredDEK }],
        {
          userId: USER_ID,
          oldestPlanId: OLDEST_PLAN,
          device: await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake)),
          keys: apiOf(fake),
          content: NOTHING_ENCRYPTED,
        },
      );

      expect(outcome.adoptedPlanIds).toEqual([OLDEST_PLAN]);
      await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), recoveredDEK);
      // Nothing was read to check the old key against.
      expect(fake.calls).not.toContain("getMyDeks");
    });

    it("keeps a deactivated device's old key retired when the oldest plan isn't among those recovered", async () => {
      const fake = makeFakeKeysApi();
      await registerThisDevice(fake);
      fake.keyRecords[0].isActive = false;
      const legacyDEK = await generateDEK();
      await storeDEK(legacyDEK, USER_ID);

      await keepRecoveredPlanDEKs(
        [{ planId: NEWER_PLAN, dek: await generateDEK() }],
        {
          userId: USER_ID,
          oldestPlanId: OLDEST_PLAN,
          device: await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake)),
          keys: apiOf(fake),
          content: NOTHING_ENCRYPTED,
        },
      );

      // Opening the oldest plan afterward, with the new active key.
      expect(
        await resolveOwnedPlanDEK({
          userId: USER_ID,
          planId: OLDEST_PLAN,
          isOldestOwnedPlan: true,
          keys: apiOf(fake),
          content: await planContentEncryptedWith(legacyDEK),
        }),
      ).toBeNull();
    });
  });

  it("takes the recovered key as it comes on a device with no key from before 1.5.0", async () => {
    // The server holds a copy for this device that isn't the recovered key.
    // Only a device upgraded from before 1.5.0 settles its old key first;
    // this one holds nothing for the plan, so nothing is read or compared.
    const fake = makeFakeKeysApi();
    const thisDevice = await registerThisDevice(fake);
    const serverCopyDEK = await generateDEK();
    fake.addDek(
      OLDEST_PLAN,
      1,
      await wrapDEK(serverCopyDEK, thisDevice.publicKey),
    );
    const recoveredDEK = await generateDEK();

    const outcome = await keepRecoveredPlanDEKs(
      [{ planId: OLDEST_PLAN, dek: recoveredDEK }],
      {
        userId: USER_ID,
        oldestPlanId: OLDEST_PLAN,
        device: await prepareDeviceKeyForRecovery(USER_ID, apiOf(fake)),
        keys: apiOf(fake),
        content: await planContentEncryptedWith(serverCopyDEK),
      },
    );

    expect(outcome.adoptedPlanIds).toEqual([OLDEST_PLAN]);
    expect(fake.calls).not.toContain("getMyDeks");
    await expectSameDEK(await getPlanDEK(USER_ID, OLDEST_PLAN), recoveredDEK);
  });
});

describe("isDeviceKeyDeactivated", () => {
  it("is false on a device that has no key, without asking the server", async () => {
    const fake = makeFakeKeysApi();

    expect(await isDeviceKeyDeactivated(USER_ID, apiOf(fake))).toBe(false);
    expect(fake.calls).not.toContain("getMyKeys");
  });

  it("is false while the server lists this device's key as active", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);

    expect(await isDeviceKeyDeactivated(USER_ID, apiOf(fake))).toBe(false);
  });

  it("is true once the server has deactivated this device's key", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    fake.keyRecords[0].isActive = false;

    expect(await isDeviceKeyDeactivated(USER_ID, apiOf(fake))).toBe(true);
  });

  it("is false when the server no longer lists this device's key", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    fake.keyRecords.length = 0;

    expect(await isDeviceKeyDeactivated(USER_ID, apiOf(fake))).toBe(false);
  });
});

describe("ensureDeviceKey", () => {
  it("registers a device key for an account that has none", async () => {
    const fake = makeFakeKeysApi();

    const deviceKey = await ensureDeviceKey(USER_ID, apiOf(fake));

    expect(fake.keyRecords).toHaveLength(1);
    expect(fake.keyRecords[0].keyType).toBe("device");
    expect(deviceKey.keyVersion).toBe(fake.keyRecords[0].keyVersion);
    expect(await getPrivateKey(USER_ID)).not.toBeNull();
    expect(await getKeyVersion(USER_ID)).toBe(deviceKey.keyVersion);
  });

  it("does nothing when the server already knows this device", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);

    const first = await ensureDeviceKey(USER_ID, apiOf(fake));
    const second = await ensureDeviceKey(USER_ID, apiOf(fake));

    expect(first.keyVersion).toBe(1);
    expect(second.keyVersion).toBe(1);
    expect(fake.calls).not.toContain("registerKey");
  });

  it("doesn't register a new key on a device the server has deactivated", async () => {
    const fake = makeFakeKeysApi();
    await registerThisDevice(fake);
    fake.keyRecords[0].isActive = false;

    await expect(ensureDeviceKey(USER_ID, apiOf(fake))).rejects.toBeInstanceOf(
      DeviceKeyRevokedError,
    );
    expect(fake.calls).not.toContain("registerKey");
    expect(fake.keyRecords).toHaveLength(1);
  });

  it("lets the account's first plan be created with a copy for this device", async () => {
    const fake = makeFakeKeysApi();
    await ensureDeviceKey(USER_ID, apiOf(fake));

    const prepared = await prepareNewPlanDEK(USER_ID, apiOf(fake));

    expect(prepared?.copies.map((copy) => copy.keyVersion)).toEqual([1]);
  });
});
