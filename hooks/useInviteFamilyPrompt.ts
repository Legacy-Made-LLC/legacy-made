/**
 * useInviteFamilyPrompt - Remembers that a new plan should be followed by
 * "Who else should be able to see it?"
 *
 * Adding a plan for someone opens that plan, which rebuilds the screens
 * underneath. So the reminder is kept in the user's on-device storage, not
 * in screen state: whichever screen comes up next can still show it.
 */

import { useCallback } from "react";

import { useKeyValue, useUserStorageValue } from "@/contexts/KeyValueContext";

/** Storage key holding the id of the plan to ask about, when there is one. */
const PENDING_INVITE_PROMPT_KEY = "plan_invite_prompt_plan_id";

export function useInviteFamilyPrompt() {
  const { userStorage } = useKeyValue();
  const pendingPlanId = useUserStorageValue<string | null>({
    key: PENDING_INVITE_PROMPT_KEY,
    get: (storage) => storage.getString(PENDING_INVITE_PROMPT_KEY) ?? null,
  });

  /** Ask about this plan the next time it is open. */
  const requestInvitePrompt = useCallback(
    (planId: string) => userStorage.set(PENDING_INVITE_PROMPT_KEY, planId),
    [userStorage],
  );

  /** Forget the reminder: it was shown, answered or dismissed. */
  const clearInvitePrompt = useCallback(() => {
    userStorage.remove(PENDING_INVITE_PROMPT_KEY);
  }, [userStorage]);

  return { pendingPlanId, requestInvitePrompt, clearInvitePrompt };
}
