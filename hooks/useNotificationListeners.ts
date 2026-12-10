/**
 * useNotificationListeners — what happens when a push notification arrives
 * or is tapped.
 *
 * - Received in the foreground: show an in-app toast and refresh the caches
 *   the notification affects.
 * - Tapped: refresh the same caches, then open the screen for its type.
 *
 * Mount exactly once (the signed-in app layout). Each mount adds its own
 * listeners, so mounting it in several places handled every notification
 * several times — which is why this no longer lives in usePushNotifications.
 */

import { useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { useNavigationContainerRef, useRouter } from "expo-router";
import { useCallback, useEffect } from "react";

import { useShowTab } from "@/hooks/usePlanSwitching";
import { toast } from "@/hooks/useToast";
import { logger } from "@/lib/logger";
import { getOpenAppScreenActions } from "@/lib/navigationState";
import { queryKeys } from "@/lib/queryKeys";

/** Name of the plan detail screen in the signed-in app's stack. */
const PLAN_DETAIL_ROUTE = "plans/[planId]/index";

// ── Notification data types ─────────────────────────────────────────────────
type InvitationAcceptedData = {
  type: "invitation_accepted";
  planId: string;
  dekShared: boolean;
};

type InvitationDeclinedData = {
  type: "invitation_declined";
  planId: string;
};

type InvitationReceivedData = {
  type: "invitation_received";
  planId: string;
};

type DekSharedData = {
  type: "dek_shared";
  planId: string;
};

type ReminderData = {
  type: "reminder";
};

type NotificationData =
  | InvitationAcceptedData
  | InvitationDeclinedData
  | InvitationReceivedData
  | DekSharedData
  | ReminderData;

export function useNotificationListeners() {
  const router = useRouter();
  const navigationRef = useNavigationContainerRef();
  const showTab = useShowTab();
  const queryClient = useQueryClient();

  /**
   * Open a plan's detail screen over the tabs, so Back leads to them.
   *
   * A link isn't enough here. With a root-level screen in front (Settings,
   * a modal, an invitation) it adds a second copy of the signed-in app, and
   * behind a loader it leaves plan detail as the app's only screen.
   * getOpenAppScreenActions covers both.
   */
  const showPlanDetail = useCallback(
    (planId: string) => {
      const actions = navigationRef.isReady()
        ? getOpenAppScreenActions(navigationRef.getRootState(), {
            name: PLAN_DETAIL_ROUTE,
            params: { planId },
          })
        : null;
      if (!actions) {
        // The root stack hasn't mounted yet: leave it to Expo Router's own
        // handling of the link.
        router.navigate({ pathname: "/plans/[planId]", params: { planId } });
        return;
      }
      for (const action of actions) {
        navigationRef.dispatch(action);
      }
    },
    [navigationRef, router],
  );

  // ── Invalidate query caches based on notification type ──────────────────
  const invalidateCachesForNotification = useCallback(
    (data: NotificationData) => {
      logger.debug("Invalidating caches for push notification", {
        type: data.type,
      });

      switch (data.type) {
        case "invitation_accepted":
        case "invitation_declined":
          // Owner received update about a trusted contact — refresh the list
          queryClient.invalidateQueries({
            queryKey: queryKeys.trustedContacts.all(data.planId),
          });
          break;

        case "invitation_received":
          // Invitee received a new invitation — refresh shared plans so it appears
          queryClient.invalidateQueries({
            queryKey: queryKeys.sharedPlans.all(),
          });
          break;

        case "dek_shared":
          // Trusted contact now has decryption access — refresh shared plans
          // and crypto state so the UI reflects the new access
          queryClient.invalidateQueries({
            queryKey: queryKeys.sharedPlans.all(),
          });
          queryClient.invalidateQueries({
            queryKey: queryKeys.crypto.all(),
          });
          break;

        case "reminder":
          // Reminders are generic nudges — no cache invalidation needed
          break;
      }
    },
    [queryClient],
  );

  // ── Foreground notification listener → show toast + invalidate caches ───
  useEffect(() => {
    const subscription = Notifications.addNotificationReceivedListener(
      (notification) => {
        const { title, body, data } = notification.request.content;
        toast.info({ title: title ?? undefined, message: body ?? undefined });

        // Invalidate relevant caches if the notification has typed data
        if (data && typeof data === "object" && "type" in data) {
          invalidateCachesForNotification(data as NotificationData);
        }
      },
    );

    return () => subscription.remove();
  }, [invalidateCachesForNotification]);

  // ── Tap handler → navigate based on notification type + invalidate caches
  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const data = response.notification.request.content.data;

        // Invalidate caches on tap as well (covers background notifications
        // where the foreground listener didn't fire)
        if (data && typeof data === "object" && "type" in data) {
          invalidateCachesForNotification(data as NotificationData);
        }

        // Route based on notification type
        const notifData = data as NotificationData | undefined;
        // A tap can arrive while the tabs aren't mounted (an account with
        // no plan sees the welcome list, a loader covers the app at launch)
        // or with a root-level screen in front. showTab and showPlanDetail
        // read the navigation state first; a plain push or navigate there
        // adds a second copy of the tabs or of the app.
        if (notifData?.type === "reminder") {
          showTab("/(app)/(tabs)/home");
        } else if (
          notifData?.type === "invitation_accepted" ||
          notifData?.type === "invitation_declined"
        ) {
          // A trusted contact answered: show that plan and who can see it.
          showPlanDetail(notifData.planId);
        } else {
          showTab("/(app)/(tabs)/plans");
        }
      },
    );

    return () => subscription.remove();
  }, [showTab, showPlanDetail, invalidateCachesForNotification]);
}
