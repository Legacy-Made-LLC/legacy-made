/**
 * Legacy Made recovery (KMS escrow): putting plan keys in escrow and
 * taking them out
 *
 * Plain functions that take the API services they call, so the rules can be
 * tested without the app. The mutations in hooks/queries wrap them.
 */

import QuickCrypto from "react-native-quick-crypto";

import { ApiClientError } from "@/api/errors";
import type { KeysService } from "@/api/keys";
import type { PlansService } from "@/api/plans";
import type { Plan } from "@/api/types";
import { base64ToUint8, uint8ToBase64 } from "@/lib/crypto/aes";
import { exportDEK } from "@/lib/crypto/keys";
import {
  type PlanContentApi,
  resolveOwnedPlanDEKs,
} from "@/lib/crypto/planKeys";
import { newPlanStartsWithEscrow } from "@/lib/escrowPlans";
import { logger } from "@/lib/logger";

/** The owned plans a backup works on. */
export interface BackupPlansInput {
  /** Ids of the plans the user owns */
  planIds: string[];
  /** Id of the oldest of them (the plan a pre-multi-plan key belongs to) */
  oldestPlanId: string | null;
  userId: string;
}

/** Which plans a backup reached. */
export interface BackupCoverage {
  /** Plans the backup now covers */
  coveredPlanIds: string[];
  /** Plans it couldn't cover (not unlocked on this device, or the save failed) */
  uncoveredPlanIds: string[];
  /**
   * The uncovered plans whose save failed. Their key is on this device, so
   * trying again can work; the rest need to be unlocked here first.
   */
  failedPlanIds: string[];
}

/**
 * None of the plans a backup was asked to cover has its key on this device,
 * and nothing else went wrong. The way forward is to get the plan onto this
 * device (open it and restore it), not to try again.
 */
export class NoPlanKeyOnDeviceError extends Error {
  constructor() {
    super("No encryption key found");
    this.name = "NoPlanKeyOnDeviceError";
  }
}

/**
 * Run one step per plan and sort the plans by whether it worked.
 *
 * @param planIds every plan the backup should cover
 * @param run the step; return false (or throw) when the plan wasn't covered
 * @param failureMessage logged with the error when a step throws
 * @throws when no plan was covered at all: the last error a step threw, or
 *   NoPlanKeyOnDeviceError when no step threw
 */
export async function coverPlans(
  planIds: string[],
  run: (planId: string) => Promise<boolean>,
  failureMessage: string,
): Promise<BackupCoverage> {
  const coveredPlanIds: string[] = [];
  const uncoveredPlanIds: string[] = [];
  const failedPlanIds: string[] = [];
  let lastError: unknown = null;

  for (const planId of planIds) {
    try {
      const covered = await run(planId);
      (covered ? coveredPlanIds : uncoveredPlanIds).push(planId);
    } catch (error) {
      logger.error(failureMessage, error, { planId });
      lastError = error;
      uncoveredPlanIds.push(planId);
      failedPlanIds.push(planId);
    }
  }

  if (coveredPlanIds.length === 0) {
    throw lastError ?? new NoPlanKeyOnDeviceError();
  }
  return { coveredPlanIds, uncoveredPlanIds, failedPlanIds };
}

/**
 * Fetch the escrow RSA public key and import it for encrypting DEKs
 * (RSA-OAEP, SHA-256).
 */
async function fetchEscrowPublicKey(
  keysService: Pick<KeysService, "getEscrowPublicKey">,
) {
  // 1. Fetch the escrow RSA public key (SPKI/DER, base64)
  const { publicKey: publicKeyBase64 } = await keysService.getEscrowPublicKey();

  // 2. Import as RSA-OAEP public key
  return QuickCrypto.subtle.importKey(
    "spki",
    base64ToUint8(publicKeyBase64),
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["encrypt"],
  );
}

/**
 * Encrypt a DEK with the escrow RSA public key, so the plaintext DEK is
 * never sent to the server.
 * @returns base64 ciphertext
 */
async function encryptDekForEscrow(
  dek: CryptoKey,
  escrowPublicKey: Awaited<ReturnType<typeof fetchEscrowPublicKey>>,
): Promise<string> {
  const dekBytes = base64ToUint8(await exportDEK(dek));
  const ciphertext = await QuickCrypto.subtle.encrypt(
    { name: "RSA-OAEP" },
    escrowPublicKey,
    dekBytes,
  );
  // Zero the raw DEK bytes after encryption
  dekBytes.fill(0);

  return uint8ToBase64(new Uint8Array(ciphertext));
}

/** The parts of the keys API that putting a key in escrow calls. */
type EscrowKeysApi = Pick<
  KeysService,
  "getEscrowPublicKey" | "enableEscrow" | "getMyDeks" | "getMyKeys" | "storeDek"
>;

/**
 * Put the given plans' keys in KMS escrow.
 *
 * Each DEK is encrypted on this device with the escrow RSA public key, and
 * only the ciphertext is sent.
 *
 * @param content reads a plan's data, so a key the server holds for this
 *   device can be checked before it is used (see resolveOwnedPlanDEK)
 * @throws when no plan could be covered (NoPlanKeyOnDeviceError when the
 *   only reason is that no key is on this device)
 */
export async function escrowPlanKeys(
  { planIds, oldestPlanId, userId }: BackupPlansInput,
  keys: EscrowKeysApi,
  content: PlanContentApi,
): Promise<BackupCoverage> {
  const [escrowPublicKey, deks] = await Promise.all([
    fetchEscrowPublicKey(keys),
    resolveOwnedPlanDEKs({ userId, planIds, oldestPlanId, keys, content }),
  ]);

  return coverPlans(
    planIds,
    async (planId) => {
      const dek = deks.get(planId);
      if (!dek) return false;
      const encryptedDek = await encryptDekForEscrow(dek, escrowPublicKey);
      await keys.enableEscrow({ planId, encryptedDek });
      return true;
    },
    "E2EE: Failed to put a plan's key in escrow",
  );
}

/** One flip of a plan's Legacy Made recovery switch. */
export interface SetPlanEscrowInput {
  /** A plan the user owns */
  planId: string;
  /** True to turn recovery on for the plan, false to turn it off */
  turnOn: boolean;
  /** Id of the oldest plan the user owns (see resolveOwnedPlanDEK) */
  oldestPlanId: string | null;
  userId: string;
}

/**
 * How a flip of the switch ended:
 * - "changed": the server holds the new setting.
 * - "key_not_on_device": recovery couldn't be turned on because this device
 *   doesn't hold the plan's key. Nothing changed, and trying again won't
 *   help until the plan is on this device.
 */
export type SetPlanEscrowResult = "changed" | "key_not_on_device";

/**
 * Turn Legacy Made recovery (KMS escrow) on or off for one plan, and no
 * other.
 *
 * - On: encrypts the plan's key for escrow on this device and stores it.
 * - Off: the server deletes the plan's escrow copy. Needs no key, and a
 *   plan that has no copy counts as already off.
 *
 * @returns how it ended (see SetPlanEscrowResult). A key that isn't on this
 *   device is a result, not an error, so it isn't retried or reported as a
 *   bug.
 * @throws when the server couldn't be reached or refused the change
 */
export async function setPlanEscrow(
  { planId, turnOn, oldestPlanId, userId }: SetPlanEscrowInput,
  keys: EscrowKeysApi & Pick<KeysService, "revokeEscrow">,
  content: PlanContentApi,
): Promise<SetPlanEscrowResult> {
  if (turnOn) {
    try {
      await escrowPlanKeys(
        { planIds: [planId], oldestPlanId, userId },
        keys,
        content,
      );
    } catch (error) {
      if (!(error instanceof NoPlanKeyOnDeviceError)) throw error;
      // Expected on a device the plan's key hasn't reached.
      logger.info("E2EE: Plan key isn't on this device; escrow not on", {
        planId,
      });
      return "key_not_on_device";
    }
    return "changed";
  }

  try {
    await keys.revokeEscrow(planId);
  } catch (error) {
    // 404: the plan has no escrow copy (turned off on another device), so
    // it is already off.
    const alreadyOff =
      error instanceof ApiClientError && error.statusCode === 404;
    if (!alreadyOff) throw error;
    logger.info("E2EE: Escrow recovery was already off for the plan", {
      planId,
    });
  }
  return "changed";
}

/**
 * Give a new plan its starting setting for Legacy Made recovery (escrow).
 *
 * The new plan copies the user's own plan, or the oldest plan they own when
 * they have no own plan (see newPlanStartsWithEscrow). When that plan has
 * recovery on, the new plan's key is put in escrow too.
 *
 * Best effort: a failure is logged and leaves the new plan's switch off,
 * where the user can turn it on. Never throws.
 *
 * @param newPlanId the plan that was just created
 * @param ownedPlansBefore the plans owned before it, when they were loaded;
 *   otherwise the owned plans are read from the server
 */
export async function startNewPlanEscrow(
  newPlanId: string,
  ownedPlansBefore: readonly Plan[] | undefined,
  userId: string,
  plans: Pick<PlansService, "list">,
  keys: EscrowKeysApi & Pick<KeysService, "listDeks">,
  content: PlanContentApi,
): Promise<void> {
  try {
    // 1. The plans the new one can copy its setting from. The new plan is
    //    left out: a list read after it was created includes it.
    const otherOwnedPlans = (ownedPlansBefore ?? (await plans.list())).filter(
      (plan) => plan.id !== newPlanId,
    );

    // 2. The plans that have recovery on.
    const copies = await keys.listDeks();
    const escrowPlanIds = copies
      .filter((copy) => copy.dekType === "escrow")
      .map((copy) => copy.planId);
    if (!newPlanStartsWithEscrow(otherOwnedPlans, escrowPlanIds)) return;

    // 3. Turn it on for the new plan.
    await escrowPlanKeys(
      // A new plan is never the oldest one, so no pre-multi-plan key applies.
      { planIds: [newPlanId], oldestPlanId: null, userId },
      keys,
      content,
    );
  } catch (error) {
    logger.error(
      "E2EE: Couldn't turn on escrow recovery for the new plan",
      error,
      { planId: newPlanId },
    );
  }
}
