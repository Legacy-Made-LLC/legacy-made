/**
 * Key copies of deleted plans: recovery document and device linking, with
 * real Web Crypto, an in-memory SecureStore and jest stand-ins for the API.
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

jest.mock("@/lib/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { ApiClientError } from "@/api/errors";
import type { DeletedPlan } from "@/api/types";
import { logger } from "@/lib/logger";
import * as SecureStore from "expo-secure-store";

import {
  listDeletedPlanIds,
  removeDeletedPlansRecoveryCopies,
  shareDeletedPlanKeysWithDevice,
  syncDeletedPlansToRecoveryDocument,
} from "./deletedPlanKeys";
import {
  exportDEK,
  generateDEK,
  generateKeyPair,
  storePlanDEK,
  unwrapDEK,
} from "./keys";

const USER_ID = "user_1";
const DELETED_HERE = "plan-deleted-key-here";
const DELETED_ELSEWHERE = "plan-deleted-key-elsewhere";

/** Stands in for the document's wrapping: names the key it was given. */
const wrapForDocument = async (dek: CryptoKey) =>
  `for-the-new-document:${await exportDEK(dek)}`;

/** Put a plan's key on this device, as a plan opened here has it. */
async function holdKeyFor(planId: string): Promise<CryptoKey> {
  const dek = await generateDEK();
  await storePlanDEK(dek, USER_ID, planId);
  return dek;
}

beforeEach(() => {
  (SecureStore as unknown as { __clear: () => void }).__clear();
  jest.clearAllMocks();
});

describe("listDeletedPlanIds", () => {
  it("answers the ids of the deleted plans", async () => {
    const listDeleted = jest.fn(async () => [
      { id: DELETED_HERE } as DeletedPlan,
      { id: DELETED_ELSEWHERE } as DeletedPlan,
    ]);

    expect(await listDeletedPlanIds({ listDeleted })).toEqual([
      DELETED_HERE,
      DELETED_ELSEWHERE,
    ]);
  });

  it("answers none, and logs, when the list can't be read", async () => {
    const listDeleted = jest.fn(async () => {
      throw new Error("Network request failed");
    });

    expect(await listDeletedPlanIds({ listDeleted })).toEqual([]);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});

describe("syncDeletedPlansToRecoveryDocument", () => {
  it("covers a deleted plan whose key is here, and clears the copy of one whose key isn't", async () => {
    const heldDEK = await holdKeyFor(DELETED_HERE);
    const keys = {
      rotateDek: jest.fn(async () => []),
      deleteDek: jest.fn(async () => undefined),
    };

    const outcome = await syncDeletedPlansToRecoveryDocument({
      userId: USER_ID,
      deletedPlanIds: [DELETED_HERE, DELETED_ELSEWHERE],
      keyVersion: 3,
      wrapForDocument,
      keys,
    });

    expect(outcome).toEqual({
      coveredPlanIds: [DELETED_HERE],
      clearedPlanIds: [DELETED_ELSEWHERE],
      failedPlanIds: [],
    });
    // The new copy holds that plan's key, for this device's key version.
    expect(keys.rotateDek.mock.calls).toEqual([
      [
        {
          planId: DELETED_HERE,
          newDeks: [
            {
              recipientId: USER_ID,
              dekType: "recovery",
              encryptedDek: `for-the-new-document:${await exportDEK(heldDEK)}`,
              keyVersion: 3,
            },
          ],
        },
      ],
    ]);
    expect(keys.deleteDek.mock.calls).toEqual([
      [DELETED_ELSEWHERE, "recovery"],
    ]);
  });

  it("goes on to the other plans when one fails, and never throws", async () => {
    await holdKeyFor(DELETED_HERE);
    const keys = {
      rotateDek: jest.fn(async () => {
        throw new Error("Network request failed");
      }),
      deleteDek: jest.fn(async () => undefined),
    };

    const outcome = await syncDeletedPlansToRecoveryDocument({
      userId: USER_ID,
      deletedPlanIds: [DELETED_HERE, DELETED_ELSEWHERE],
      keyVersion: 3,
      wrapForDocument,
      keys,
    });

    expect(outcome).toEqual({
      coveredPlanIds: [],
      clearedPlanIds: [DELETED_ELSEWHERE],
      failedPlanIds: [DELETED_HERE],
    });
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it("leaves out a plan whose 30 days ended after the list was read", async () => {
    await holdKeyFor(DELETED_HERE);
    const keys = {
      rotateDek: jest.fn(async () => {
        throw new ApiClientError("Plan not found", 404);
      }),
      deleteDek: jest.fn(async () => undefined),
    };

    const outcome = await syncDeletedPlansToRecoveryDocument({
      userId: USER_ID,
      deletedPlanIds: [DELETED_HERE, DELETED_ELSEWHERE],
      keyVersion: 3,
      wrapForDocument,
      keys,
    });

    // Not a failure: there is nothing left to restore, so nothing to warn
    // the person about.
    expect(outcome).toEqual({
      coveredPlanIds: [],
      clearedPlanIds: [DELETED_ELSEWHERE],
      failedPlanIds: [],
    });
    // Sent twice: the first 404 could have been a restore in progress.
    expect(keys.rotateDek).toHaveBeenCalledTimes(2);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("leaves out a plan that is gone when its copy was to be cleared", async () => {
    // No key for this plan here: its recovery copy is removed, not replaced.
    const keys = {
      rotateDek: jest.fn(async () => []),
      deleteDek: jest.fn(async () => {
        throw new ApiClientError("Plan not found", 404);
      }),
    };

    const outcome = await syncDeletedPlansToRecoveryDocument({
      userId: USER_ID,
      deletedPlanIds: [DELETED_ELSEWHERE],
      keyVersion: 3,
      wrapForDocument,
      keys,
    });

    expect(outcome).toEqual({
      coveredPlanIds: [],
      clearedPlanIds: [],
      failedPlanIds: [],
    });
    // The copy was to be removed, not replaced, and was sent twice.
    expect(keys.deleteDek).toHaveBeenCalledTimes(2);
    expect(keys.rotateDek).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("covers a plan that was being restored when its copy was first sent", async () => {
    await holdKeyFor(DELETED_HERE);
    const keys = {
      rotateDek: jest
        .fn<Promise<never[]>, [unknown]>()
        .mockRejectedValueOnce(new ApiClientError("Plan not found", 404))
        .mockResolvedValueOnce([]),
      deleteDek: jest.fn(async () => undefined),
    };

    const outcome = await syncDeletedPlansToRecoveryDocument({
      userId: USER_ID,
      deletedPlanIds: [DELETED_HERE],
      keyVersion: 3,
      wrapForDocument,
      keys,
    });

    expect(outcome).toEqual({
      coveredPlanIds: [DELETED_HERE],
      clearedPlanIds: [],
      failedPlanIds: [],
    });
    expect(keys.rotateDek).toHaveBeenCalledTimes(2);
  });

  it("does nothing with no deleted plan", async () => {
    const keys = { rotateDek: jest.fn(), deleteDek: jest.fn() };

    await syncDeletedPlansToRecoveryDocument({
      userId: USER_ID,
      deletedPlanIds: [],
      keyVersion: 3,
      wrapForDocument,
      keys,
    });

    expect(keys.rotateDek).not.toHaveBeenCalled();
    expect(keys.deleteDek).not.toHaveBeenCalled();
  });
});

describe("removeDeletedPlansRecoveryCopies", () => {
  it("removes the recovery copy of every deleted plan", async () => {
    const keys = { deleteDek: jest.fn(async () => undefined) };

    await removeDeletedPlansRecoveryCopies(
      [DELETED_HERE, DELETED_ELSEWHERE],
      keys,
    );

    expect(keys.deleteDek.mock.calls).toEqual([
      [DELETED_HERE, "recovery"],
      [DELETED_ELSEWHERE, "recovery"],
    ]);
  });

  it("fails when a copy can't be removed, so the person knows to try again", async () => {
    const keys = {
      deleteDek: jest.fn(async () => {
        throw new Error("Network request failed");
      }),
    };

    await expect(
      removeDeletedPlansRecoveryCopies([DELETED_HERE], keys),
    ).rejects.toThrow("Network request failed");
  });

  it("goes on past a plan whose 30 days ended after the list was read", async () => {
    const keys = {
      deleteDek: jest.fn(async (planId: string) => {
        if (planId === DELETED_HERE) {
          throw new ApiClientError("Plan not found", 404);
        }
      }),
    };

    await removeDeletedPlansRecoveryCopies(
      [DELETED_HERE, DELETED_ELSEWHERE],
      keys,
    );

    expect(keys.deleteDek.mock.calls).toEqual([
      [DELETED_HERE, "recovery"],
      [DELETED_ELSEWHERE, "recovery"],
    ]);
  });

  it("still fails for a refusal that isn't about a plan that is gone", async () => {
    const keys = {
      deleteDek: jest.fn(async () => {
        throw new ApiClientError("Too many requests", 429);
      }),
    };

    await expect(
      removeDeletedPlansRecoveryCopies([DELETED_HERE, DELETED_ELSEWHERE], keys),
    ).rejects.toThrow("Too many requests");
    expect(keys.deleteDek).toHaveBeenCalledTimes(1);
  });
});

describe("shareDeletedPlanKeysWithDevice", () => {
  it("stores a copy the new device can open, only for the deleted plans whose key is here", async () => {
    const heldDEK = await holdKeyFor(DELETED_HERE);
    const newDevice = await generateKeyPair();
    const keys = { storeDek: jest.fn(async (copy) => copy) };

    const shared = await shareDeletedPlanKeysWithDevice({
      userId: USER_ID,
      deletedPlanIds: [DELETED_HERE, DELETED_ELSEWHERE],
      recipientPublicKey: newDevice.publicKey,
      keyVersion: 4,
      keys,
    });

    expect(shared).toEqual([DELETED_HERE]);
    expect(keys.storeDek).toHaveBeenCalledTimes(1);
    const stored = keys.storeDek.mock.calls[0][0];
    expect(stored).toMatchObject({
      planId: DELETED_HERE,
      recipientId: USER_ID,
      dekType: "device",
      keyVersion: 4,
    });
    // Only the new device's private key opens it, to that plan's key.
    const opened = await unwrapDEK(stored.encryptedDek, newDevice.privateKey);
    expect(await exportDEK(opened)).toBe(await exportDEK(heldDEK));
  });

  it("counts a plan the new device already has a copy for (409)", async () => {
    await holdKeyFor(DELETED_HERE);
    const newDevice = await generateKeyPair();
    const keys = {
      storeDek: jest.fn(async () => {
        throw new ApiClientError(
          "This plan already has a key copy for that key",
          409,
        );
      }),
    };

    const shared = await shareDeletedPlanKeysWithDevice({
      userId: USER_ID,
      deletedPlanIds: [DELETED_HERE],
      recipientPublicKey: newDevice.publicKey,
      keyVersion: 4,
      keys,
    });

    expect(shared).toEqual([DELETED_HERE]);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("logs a plan that fails and goes on, without throwing", async () => {
    await holdKeyFor(DELETED_HERE);
    await holdKeyFor(DELETED_ELSEWHERE);
    const newDevice = await generateKeyPair();
    const keys = {
      storeDek: jest
        .fn()
        .mockRejectedValueOnce(new Error("Network request failed"))
        .mockImplementation(async (copy) => copy),
    };

    const shared = await shareDeletedPlanKeysWithDevice({
      userId: USER_ID,
      deletedPlanIds: [DELETED_HERE, DELETED_ELSEWHERE],
      recipientPublicKey: newDevice.publicKey,
      keyVersion: 4,
      keys,
    });

    expect(shared).toEqual([DELETED_ELSEWHERE]);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});
