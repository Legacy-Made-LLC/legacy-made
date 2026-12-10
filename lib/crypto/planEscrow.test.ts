/**
 * Legacy Made recovery (escrow) for one plan and for a new plan, with real
 * Web Crypto, an in-memory SecureStore and an in-memory stand-in for the
 * API.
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
import type { Plan } from "@/api/types";
import { logger } from "@/lib/logger";
import * as SecureStore from "expo-secure-store";

import { exportDEK, generateDEK, storePlanDEK } from "./keys";
import { setPlanEscrow, startNewPlanEscrow } from "./planEscrow";
import type { PlanContentApi } from "./planKeys";

const USER_ID = "user_1";
const OWN_PLAN = "plan-own";
const MOM_PLAN = "plan-mom";
const NEW_PLAN = "plan-new";

/** A plan that holds nothing encrypted (no key here is checked against it). */
const NOTHING_ENCRYPTED = {
  entries: { listAll: async () => [] },
  wishes: { listAll: async () => [] },
  messages: { listAll: async () => [] },
} as unknown as PlanContentApi;

/** A key pair standing in for the escrow key Legacy Made holds in KMS. */
async function generateEscrowKeyPair(): Promise<CryptoKeyPair> {
  return globalThis.crypto.subtle.generateKey(
    {
      name: "RSA-OAEP",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["encrypt", "decrypt"],
  );
}

/** One escrow copy as `keys.enableEscrow` received it. */
interface StoredEscrowCopy {
  planId: string;
  encryptedDek: string;
}

/**
 * In-memory stand-in for the parts of the API escrow calls. Every method is
 * a jest.fn, so a test can make one fail or check that it wasn't called.
 *
 * @param escrowKeyPair the escrow key pair (see generateEscrowKeyPair)
 * @param plansWithEscrowOn ids of the plans the server lists an escrow copy for
 */
async function makeFakeApi(
  escrowKeyPair: CryptoKeyPair,
  plansWithEscrowOn: string[] = [],
) {
  const publicKey = Buffer.from(
    await globalThis.crypto.subtle.exportKey("spki", escrowKeyPair.publicKey),
  ).toString("base64");

  const keys = {
    getEscrowPublicKey: jest.fn(async () => ({ publicKey })),
    enableEscrow: jest.fn(async (copy: StoredEscrowCopy) => ({
      id: `escrow-${copy.planId}`,
      enabled: true,
    })),
    revokeEscrow: jest.fn(async (planId: string): Promise<void> => {
      void planId;
    }),
    // This device has no device key in these tests, so a plan's key is on
    // the device only when the test stored it there.
    getMyDeks: jest.fn(async () => []),
    getMyKeys: jest.fn(async () => []),
    storeDek: jest.fn(),
    listDeks: jest.fn(async () =>
      plansWithEscrowOn.map((planId) => ({ planId, dekType: "escrow" })),
    ),
  };
  const plans = { list: jest.fn(async (): Promise<Plan[]> => []) };

  return {
    keys,
    plans,
    /** The fakes, typed as the services the functions expect. */
    keysApi: keys as unknown as Parameters<typeof startNewPlanEscrow>[4] &
      Parameters<typeof setPlanEscrow>[1],
    plansApi: plans as Parameters<typeof startNewPlanEscrow>[3],
    /** What the escrow key holder gets when it opens a stored copy. */
    openEscrowCopy: async (copy: StoredEscrowCopy): Promise<string> => {
      const plaintext = await globalThis.crypto.subtle.decrypt(
        { name: "RSA-OAEP" },
        escrowKeyPair.privateKey,
        Buffer.from(copy.encryptedDek, "base64"),
      );
      return Buffer.from(plaintext).toString("base64");
    },
  };
}

/** Put a new key for the plan on this device, as if the plan were unlocked. */
async function unlockPlanHere(planId: string): Promise<CryptoKey> {
  const dek = await generateDEK();
  await storePlanDEK(dek, USER_ID, planId);
  return dek;
}

const plan = (overrides: Partial<Plan>): Plan => ({
  id: OWN_PLAN,
  userId: USER_ID,
  name: "My Legacy Plan",
  nickname: null,
  planType: "self",
  forName: null,
  forLastName: null,
  forCalledName: null,
  forRelationship: null,
  forEmail: null,
  e2eeEnabled: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

let escrowKeyPair: CryptoKeyPair;

beforeAll(async () => {
  escrowKeyPair = await generateEscrowKeyPair();
});

beforeEach(() => {
  (SecureStore as unknown as { __clear: () => void }).__clear();
  jest.clearAllMocks();
});

describe("setPlanEscrow", () => {
  it("turning on stores an escrow copy of that plan's key and no other plan's", async () => {
    const fake = await makeFakeApi(escrowKeyPair);
    const ownDEK = await unlockPlanHere(OWN_PLAN);
    const momDEK = await unlockPlanHere(MOM_PLAN);

    const result = await setPlanEscrow(
      {
        planId: MOM_PLAN,
        turnOn: true,
        oldestPlanId: OWN_PLAN,
        userId: USER_ID,
      },
      fake.keysApi,
      NOTHING_ENCRYPTED,
    );

    expect(result).toBe("changed");
    expect(fake.keys.enableEscrow).toHaveBeenCalledTimes(1);
    const stored = fake.keys.enableEscrow.mock.calls[0][0];
    expect(stored.planId).toBe(MOM_PLAN);
    // The copy opens to Mom's plan key, and only the escrow key opens it.
    const opened = await fake.openEscrowCopy(stored);
    expect(opened).toBe(await exportDEK(momDEK));
    expect(opened).not.toBe(await exportDEK(ownDEK));
    expect(stored.encryptedDek).not.toBe(await exportDEK(momDEK));
    expect(fake.keys.revokeEscrow).not.toHaveBeenCalled();
  });

  it("turning off deletes that plan's copy only, and needs no key", async () => {
    const fake = await makeFakeApi(escrowKeyPair, [OWN_PLAN, MOM_PLAN]);
    // No key for either plan is on this device.

    const result = await setPlanEscrow(
      {
        planId: MOM_PLAN,
        turnOn: false,
        oldestPlanId: OWN_PLAN,
        userId: USER_ID,
      },
      fake.keysApi,
      NOTHING_ENCRYPTED,
    );

    expect(result).toBe("changed");
    expect(fake.keys.revokeEscrow).toHaveBeenCalledTimes(1);
    expect(fake.keys.revokeEscrow).toHaveBeenCalledWith(MOM_PLAN);
    expect(fake.keys.enableEscrow).not.toHaveBeenCalled();
    expect(fake.keys.getEscrowPublicKey).not.toHaveBeenCalled();
    expect(fake.keys.getMyDeks).not.toHaveBeenCalled();
  });

  it("treats a plan that has no escrow copy as already off", async () => {
    const fake = await makeFakeApi(escrowKeyPair);
    fake.keys.revokeEscrow.mockRejectedValueOnce(
      new ApiClientError("No escrow DEK found", 404),
    );

    await expect(
      setPlanEscrow(
        {
          planId: MOM_PLAN,
          turnOn: false,
          oldestPlanId: OWN_PLAN,
          userId: USER_ID,
        },
        fake.keysApi,
        NOTHING_ENCRYPTED,
      ),
    ).resolves.toBe("changed");
  });

  it("fails when turning off fails for any other reason", async () => {
    const fake = await makeFakeApi(escrowKeyPair);
    const serverError = new ApiClientError("Server error", 500);
    fake.keys.revokeEscrow.mockRejectedValueOnce(serverError);

    await expect(
      setPlanEscrow(
        {
          planId: MOM_PLAN,
          turnOn: false,
          oldestPlanId: OWN_PLAN,
          userId: USER_ID,
        },
        fake.keysApi,
        NOTHING_ENCRYPTED,
      ),
    ).rejects.toBe(serverError);
  });

  it("reports a key that isn't on this device as a result, not an error", async () => {
    const fake = await makeFakeApi(escrowKeyPair);
    // The own plan is unlocked here; Mom's plan isn't.
    await unlockPlanHere(OWN_PLAN);

    await expect(
      setPlanEscrow(
        {
          planId: MOM_PLAN,
          turnOn: true,
          oldestPlanId: OWN_PLAN,
          userId: USER_ID,
        },
        fake.keysApi,
        NOTHING_ENCRYPTED,
      ),
    ).resolves.toBe("key_not_on_device");
    // Nothing was stored, and the own plan's key wasn't used in its place.
    expect(fake.keys.enableEscrow).not.toHaveBeenCalled();
  });

  it("fails when the server refuses the escrow copy", async () => {
    const fake = await makeFakeApi(escrowKeyPair);
    await unlockPlanHere(MOM_PLAN);
    const serverError = new ApiClientError("Server error", 500);
    fake.keys.enableEscrow.mockRejectedValueOnce(serverError);

    // A failed save is an error (it can be tried again), never "the key
    // isn't on this device".
    await expect(
      setPlanEscrow(
        {
          planId: MOM_PLAN,
          turnOn: true,
          oldestPlanId: OWN_PLAN,
          userId: USER_ID,
        },
        fake.keysApi,
        NOTHING_ENCRYPTED,
      ),
    ).rejects.toBe(serverError);
  });

  it("fails when the escrow public key can't be fetched", async () => {
    const fake = await makeFakeApi(escrowKeyPair);
    await unlockPlanHere(MOM_PLAN);
    const offline = new Error("Network request failed");
    fake.keys.getEscrowPublicKey.mockRejectedValueOnce(offline);

    await expect(
      setPlanEscrow(
        {
          planId: MOM_PLAN,
          turnOn: true,
          oldestPlanId: OWN_PLAN,
          userId: USER_ID,
        },
        fake.keysApi,
        NOTHING_ENCRYPTED,
      ),
    ).rejects.toBe(offline);
    expect(fake.keys.enableEscrow).not.toHaveBeenCalled();
  });
});

describe("startNewPlanEscrow", () => {
  const ownPlan = plan({ id: OWN_PLAN });
  const momPlan = plan({
    id: MOM_PLAN,
    planType: "dependent",
    forName: "Mom",
    createdAt: "2026-03-01T00:00:00.000Z",
  });
  const newPlan = plan({
    id: NEW_PLAN,
    planType: "dependent",
    forName: "Pat",
    createdAt: "2026-12-01T00:00:00.000Z",
  });

  it("puts the new plan's key in escrow when the own plan has recovery on", async () => {
    const fake = await makeFakeApi(escrowKeyPair, [OWN_PLAN]);
    await unlockPlanHere(OWN_PLAN);
    const newDEK = await unlockPlanHere(NEW_PLAN);

    await startNewPlanEscrow(
      NEW_PLAN,
      [ownPlan, momPlan],
      USER_ID,
      fake.plansApi,
      fake.keysApi,
      NOTHING_ENCRYPTED,
    );

    // Only the new plan is written, with its own key.
    expect(fake.keys.enableEscrow).toHaveBeenCalledTimes(1);
    const stored = fake.keys.enableEscrow.mock.calls[0][0];
    expect(stored.planId).toBe(NEW_PLAN);
    expect(await fake.openEscrowCopy(stored)).toBe(await exportDEK(newDEK));
    // The plans were already loaded, so they weren't read again.
    expect(fake.plans.list).not.toHaveBeenCalled();
  });

  it("leaves the new plan off when the own plan has recovery off", async () => {
    // Mom's plan has it on, but the own plan decides.
    const fake = await makeFakeApi(escrowKeyPair, [MOM_PLAN]);
    await unlockPlanHere(NEW_PLAN);

    await startNewPlanEscrow(
      NEW_PLAN,
      [ownPlan, momPlan],
      USER_ID,
      fake.plansApi,
      fake.keysApi,
      NOTHING_ENCRYPTED,
    );

    expect(fake.keys.enableEscrow).not.toHaveBeenCalled();
    expect(fake.keys.getEscrowPublicKey).not.toHaveBeenCalled();
  });

  it("doesn't count the new plan itself when the plans are read after it was created", async () => {
    // The new plan is the user's own plan. If it counted, it would be the
    // plan to copy (an own plan comes first) and it has no escrow copy, so
    // the new plan would start off. Left out, Mom's plan (on) decides.
    const newOwnPlan = plan({
      id: NEW_PLAN,
      planType: "self",
      createdAt: "2026-12-01T00:00:00.000Z",
    });
    const fake = await makeFakeApi(escrowKeyPair, [MOM_PLAN]);
    fake.plans.list.mockResolvedValueOnce([newOwnPlan, momPlan]);
    await unlockPlanHere(NEW_PLAN);

    await startNewPlanEscrow(
      NEW_PLAN,
      undefined,
      USER_ID,
      fake.plansApi,
      fake.keysApi,
      NOTHING_ENCRYPTED,
    );

    expect(fake.plans.list).toHaveBeenCalledTimes(1);
    expect(fake.keys.enableEscrow).toHaveBeenCalledTimes(1);
    expect(fake.keys.enableEscrow.mock.calls[0][0].planId).toBe(NEW_PLAN);
  });

  it("leaves the first plan of an account off", async () => {
    // A leftover escrow copy for the new plan's id doesn't count either.
    const fake = await makeFakeApi(escrowKeyPair, [NEW_PLAN]);
    fake.plans.list.mockResolvedValueOnce([newPlan]);
    await unlockPlanHere(NEW_PLAN);

    await startNewPlanEscrow(
      NEW_PLAN,
      undefined,
      USER_ID,
      fake.plansApi,
      fake.keysApi,
      NOTHING_ENCRYPTED,
    );

    expect(fake.keys.enableEscrow).not.toHaveBeenCalled();
  });

  describe("never fails the plan's creation", () => {
    it("when the plans can't be read", async () => {
      const fake = await makeFakeApi(escrowKeyPair, [OWN_PLAN]);
      fake.plans.list.mockRejectedValueOnce(
        new Error("Network request failed"),
      );

      await expect(
        startNewPlanEscrow(
          NEW_PLAN,
          undefined,
          USER_ID,
          fake.plansApi,
          fake.keysApi,
          NOTHING_ENCRYPTED,
        ),
      ).resolves.toBeUndefined();
      expect(fake.keys.enableEscrow).not.toHaveBeenCalled();
      expect(logger.error).toHaveBeenCalledTimes(1);
    });

    it("when the key copies can't be listed", async () => {
      const fake = await makeFakeApi(escrowKeyPair, [OWN_PLAN]);
      fake.keys.listDeks.mockRejectedValueOnce(
        new ApiClientError("Server error", 500),
      );

      await expect(
        startNewPlanEscrow(
          NEW_PLAN,
          [ownPlan],
          USER_ID,
          fake.plansApi,
          fake.keysApi,
          NOTHING_ENCRYPTED,
        ),
      ).resolves.toBeUndefined();
      expect(fake.keys.enableEscrow).not.toHaveBeenCalled();
      expect(logger.error).toHaveBeenCalledTimes(1);
    });

    it("when the server refuses the escrow copy", async () => {
      const fake = await makeFakeApi(escrowKeyPair, [OWN_PLAN]);
      await unlockPlanHere(NEW_PLAN);
      fake.keys.enableEscrow.mockRejectedValueOnce(
        new ApiClientError("Server error", 500),
      );

      await expect(
        startNewPlanEscrow(
          NEW_PLAN,
          [ownPlan],
          USER_ID,
          fake.plansApi,
          fake.keysApi,
          NOTHING_ENCRYPTED,
        ),
      ).resolves.toBeUndefined();
      expect(logger.error).toHaveBeenCalled();
    });

    it("when the new plan's key isn't on this device", async () => {
      const fake = await makeFakeApi(escrowKeyPair, [OWN_PLAN]);
      // The new plan's key was never stored here.

      await expect(
        startNewPlanEscrow(
          NEW_PLAN,
          [ownPlan],
          USER_ID,
          fake.plansApi,
          fake.keysApi,
          NOTHING_ENCRYPTED,
        ),
      ).resolves.toBeUndefined();
      expect(fake.keys.enableEscrow).not.toHaveBeenCalled();
      expect(logger.error).toHaveBeenCalledTimes(1);
    });
  });
});
