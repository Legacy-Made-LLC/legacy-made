/**
 * Key copies of the plans the user deleted and can still restore
 *
 * The server keeps a deleted plan's key copies for a restore and hides them
 * until then. Two things can change during those 30 days, and each must
 * reach the deleted plans too, or a restored plan comes back out of step:
 *
 * - A device is linked. It needs its own copy of each deleted plan's key, or
 *   the restored plan would be locked on it.
 * - The recovery document is replaced or removed. A deleted plan's old
 *   recovery copy would come back with a restore and count as covered by a
 *   document the person no longer has.
 *
 * Only a device that holds a deleted plan's key can make a copy of it, and
 * the key is read from this device alone: the server hands out no copy of a
 * deleted plan.
 *
 * Plain functions that take the API services they call, so the rules can be
 * tested without the app.
 */

import { ApiClientError } from "@/api/errors";
import type { KeysService } from "@/api/keys";
import type { PlansService } from "@/api/plans";
import { getPlanDEK, wrapDEK } from "@/lib/crypto/keys";
import { logger } from "@/lib/logger";

/** What became of the deleted plans' recovery copies. */
export interface DeletedPlansRecoveryOutcome {
  /** Deleted plans the new document now opens */
  coveredPlanIds: string[];
  /** Deleted plans left with no recovery copy (their key isn't on this device) */
  clearedPlanIds: string[];
  /** Deleted plans whose copy couldn't be changed; it may be out of date */
  failedPlanIds: string[];
}

/**
 * Read the ids of the user's deleted plans that can still be restored.
 *
 * For device linking only, where the deleted plans are an extra that must
 * not fail the link. The recovery document reads the list itself and stops
 * when it can't (see useKeyBackupMutations).
 *
 * @returns the ids, or an empty list when the read failed (logged)
 */
export async function listDeletedPlanIds(
  plans: Pick<PlansService, "listDeleted">,
): Promise<string[]> {
  try {
    return (await plans.listDeleted()).map((plan) => plan.id);
  } catch (error) {
    logger.error("E2EE: Couldn't read the deleted plans", error);
    return [];
  }
}

/** How many times a change to a deleted plan's copies is sent, at most. */
const DELETED_PLAN_CHANGE_TRIES = 2;

/**
 * Send a change to a deleted plan's key copies, once more if the server
 * answers 404.
 *
 * - A 404 usually means the plan's 30 days ended after the list was read.
 * - For a replaced copy (`rotateDek`) it can also mean the plan was being
 *   restored at that moment, on another device. The same call sent again
 *   then works on the restored plan.
 * - A removal (`deleteDek`) never needs the second try: during a restore it
 *   waits and removes the restored plan's copies. It gets one anyway, which
 *   costs one request for a plan that is gone.
 *
 * @param change sends the change
 * @returns false when both tries answered 404: the plan is gone
 * @throws any other failure
 */
async function changeDeletedPlanCopies(
  change: () => Promise<unknown>,
): Promise<boolean> {
  for (let tries = 1; tries <= DELETED_PLAN_CHANGE_TRIES; tries++) {
    try {
      await change();
      return true;
    } catch (error) {
      const isNotFound =
        error instanceof ApiClientError && error.statusCode === 404;
      if (!isNotFound) throw error;
    }
  }
  return false;
}

/**
 * Bring the deleted plans' recovery copies in line with a new recovery
 * document.
 *
 * - A deleted plan whose key is on this device gets a copy for the new
 *   document, in place of any older one.
 * - A deleted plan whose key isn't here loses its recovery copy, as a live
 *   plan the document can't cover does.
 * - A plan the server no longer knows (404, see changeDeletedPlanCopies) is
 *   gone with its copies. It is left out of the outcome.
 * - Never throws. A plan that fails is logged and listed, and the others go
 *   on: the document is already made by the time this runs.
 *
 * @param params.deletedPlanIds the deleted plans, read before the document
 *   was made
 * @param params.keyVersion this device's key version, which a recovery copy
 *   carries
 * @param params.wrapForDocument wraps a plan key for the new document
 */
export async function syncDeletedPlansToRecoveryDocument(params: {
  userId: string;
  deletedPlanIds: readonly string[];
  keyVersion: number;
  wrapForDocument: (dek: CryptoKey) => Promise<string>;
  keys: Pick<KeysService, "rotateDek" | "deleteDek">;
}): Promise<DeletedPlansRecoveryOutcome> {
  const { userId, deletedPlanIds, keyVersion, wrapForDocument, keys } = params;
  const outcome: DeletedPlansRecoveryOutcome = {
    coveredPlanIds: [],
    clearedPlanIds: [],
    failedPlanIds: [],
  };

  for (const planId of deletedPlanIds) {
    try {
      const dek = await getPlanDEK(userId, planId);
      const encryptedDek = dek ? await wrapForDocument(dek) : null;
      const isStillThere = await changeDeletedPlanCopies(() =>
        encryptedDek === null
          ? keys.deleteDek(planId, "recovery")
          : keys.rotateDek({
              planId,
              newDeks: [
                {
                  recipientId: userId,
                  dekType: "recovery",
                  encryptedDek,
                  keyVersion,
                },
              ],
            }),
      );
      if (!isStillThere) {
        logger.info(
          "E2EE: A deleted plan was gone before its copy was updated",
          { planId },
        );
      } else if (encryptedDek === null) {
        outcome.clearedPlanIds.push(planId);
      } else {
        outcome.coveredPlanIds.push(planId);
      }
    } catch (error) {
      logger.error(
        "E2EE: Couldn't update a deleted plan's recovery document copy",
        error,
        { planId },
      );
      outcome.failedPlanIds.push(planId);
    }
  }
  return outcome;
}

/**
 * Remove the deleted plans' recovery copies, when the recovery document is
 * removed.
 *
 * - Not best-effort, like the live plans' copies: if one can't be removed,
 *   the old document would open that plan again after a restore, and the
 *   person must know to try again.
 * - A plan the server no longer knows (404) is done: its 30 days ended
 *   after the list was read, and its copies went with it.
 *
 * @throws the first other failure
 */
export async function removeDeletedPlansRecoveryCopies(
  deletedPlanIds: readonly string[],
  keys: Pick<KeysService, "deleteDek">,
): Promise<void> {
  for (const planId of deletedPlanIds) {
    try {
      await keys.deleteDek(planId, "recovery");
    } catch (error) {
      if (error instanceof ApiClientError && error.statusCode === 404) {
        logger.info(
          "E2EE: A deleted plan was gone before its copy was removed",
          {
            planId,
          },
        );
        continue;
      }
      throw error;
    }
  }
}

/**
 * Give a newly linked device its copy of each deleted plan's key.
 *
 * - Only for the plans whose key is on this device.
 * - A copy the server already holds for the new device's key is left as it
 *   is (the server answers 409).
 * - Never throws. A plan that fails is logged: the device is linked either
 *   way, and the plan can be restored on a device that holds its key.
 *
 * @param params.recipientPublicKey the new device's public key
 * @param params.keyVersion the new device's key version
 * @returns the deleted plans the new device now has a copy for
 */
export async function shareDeletedPlanKeysWithDevice(params: {
  userId: string;
  deletedPlanIds: readonly string[];
  recipientPublicKey: CryptoKey;
  keyVersion: number;
  keys: Pick<KeysService, "storeDek">;
}): Promise<string[]> {
  const { userId, deletedPlanIds, recipientPublicKey, keyVersion, keys } =
    params;
  const sharedPlanIds: string[] = [];

  for (const planId of deletedPlanIds) {
    try {
      const dek = await getPlanDEK(userId, planId);
      if (!dek) continue;
      await keys.storeDek({
        planId,
        recipientId: userId,
        dekType: "device",
        encryptedDek: await wrapDEK(dek, recipientPublicKey),
        keyVersion,
      });
      sharedPlanIds.push(planId);
    } catch (error) {
      if (error instanceof ApiClientError && error.statusCode === 409) {
        // The new device already has a copy for this plan.
        sharedPlanIds.push(planId);
        continue;
      }
      logger.error(
        "E2EE: Couldn't store a deleted plan's key copy for the new device",
        error,
        { planId },
      );
    }
  }
  return sharedPlanIds;
}
