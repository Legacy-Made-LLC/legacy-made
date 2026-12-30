/**
 * The reminder question, asked the first time someone stops for the day.
 *
 * It uses the app's existing reminder settings and scheduler. Once it has
 * been shown, the app's own "Want a gentle reminder?" pop-up stays away too,
 * so nobody is asked twice.
 */

import { useCallback } from "react";
import { Linking } from "react-native";

import type { ReminderFrequency } from "@/api/preferences";
import { useKeyValue, useUserStorageValue } from "@/contexts/KeyValueContext";
import { usePreferences, useUpdatePreferences } from "@/hooks/queries";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { useReminderPrompt } from "@/hooks/useReminderPrompt";
import { toast } from "@/hooks/useToast";
import { shouldAskAboutReminders } from "@/lib/guidance/reminders";
import { logger } from "@/lib/logger";

const ASKED_KEY = "lgps_reminders_asked";
/** Set by useReminderPrompt when its pop-up was answered. Only read here. */
const APP_PROMPT_KEY = "legacy_made_reminder_prompt_dismissed4";

export function useReminderQuestion() {
  const { userStorage } = useKeyValue();
  const { data: preferences } = usePreferences();
  const updatePreferences = useUpdatePreferences();
  const saveAsync = updatePreferences.mutateAsync;
  const { permissionStatus, canAskPermission, requestPermission } =
    usePushNotifications();
  const saved = preferences?.notifications?.reminders;
  const { dismissPrompt } = useReminderPrompt(saved?.enabled);

  const askedHere = useUserStorageValue({
    key: ASKED_KEY,
    get: (s) => s.getBoolean(ASKED_KEY) ?? false,
  });
  const askedByApp = useUserStorageValue({
    key: APP_PROMPT_KEY,
    get: (s) => s.getBoolean(APP_PROMPT_KEY) ?? false,
  });

  /** Call when the question is shown, so closing it counts as an answer. */
  const markAsked = useCallback(() => {
    userStorage.set(ASKED_KEY, true);
    dismissPrompt();
  }, [dismissPrompt, userStorage]);

  // Never awaited: without signal a save waits for the connection, and the
  // person shouldn't have to.
  const saveReminders = useCallback(
    (reminders: { enabled: boolean; frequency?: ReminderFrequency }) => {
      saveAsync({ notifications: { reminders } }).catch((error) => {
        logger.error("Couldn't save the reminder choice", error);
        toast.error({
          message:
            "Your reminder choice wasn't saved. You can set it in Settings.",
        });
      });
    },
    [saveAsync],
  );

  const accept = useCallback(
    async (frequency: ReminderFrequency) => {
      saveReminders({ enabled: true, frequency });
      try {
        if (canAskPermission) await requestPermission();
        else await Linking.openSettings();
      } catch (error) {
        logger.error("Couldn't open the notification settings", error);
      }
    },
    [canAskPermission, requestPermission, saveReminders],
  );

  // Reminders are on by default, so "No thanks" has to turn them off.
  // Otherwise they'd start once notifications are allowed for another reason.
  const decline = useCallback(
    () => saveReminders({ enabled: false }),
    [saveReminders],
  );

  return {
    shouldAsk: shouldAskAboutReminders({
      asked: askedHere || askedByApp,
      saved,
      permission: permissionStatus,
    }),
    saved,
    opensSettings: !canAskPermission,
    markAsked,
    accept,
    decline,
  };
}
