import { useAuth } from "@clerk/expo";
import { Ionicons } from "@expo/vector-icons";
import { NativeStackHeaderProps } from "@react-navigation/native-stack";
import { onlineManager } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import * as Localization from "expo-localization";
import { Redirect, Stack } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import {
  EncryptionMigrationModal,
  EncryptionMigrationModalRef,
} from "@/components/home/EncryptionMigrationModal";

import { useApi } from "@/api/useApi";
import { ApiClientError } from "@/api/errors";
import { ErrorScreen } from "@/components/ui/ErrorScreen";
import { Header } from "@/components/ui/Header";
import Loader from "@/components/ui/Loader";
import { Menu } from "@/components/ui/Menu";
import { CONTACT_METADATA_SCHEMA } from "@/components/vault/forms/ContactForm";
import { colors, spacing, typography } from "@/constants/theme";
import { useEntitlements } from "@/data/EntitlementsProvider";
import { useOnboardingContext } from "@/data/OnboardingContext";
import { usePlan } from "@/data/PlanProvider";
import { useCreateEntry } from "@/hooks/queries";
import { useAccessRevocationGuard } from "@/hooks/useAccessRevocationGuard";
import { ReminderEnablePrompt } from "@/components/notifications/ReminderEnablePrompt";
import { useAutoMigration } from "@/hooks/useAutoMigration";
import {
  FirstPlanSetupContext,
  useFirstPlanSetup,
} from "@/hooks/useFirstPlanSetup";
import { usePendingInvitation } from "@/hooks/usePendingInvitation";
import { usePreferences } from "@/hooks/queries/usePreferencesQuery";
import { useNotificationListeners } from "@/hooks/useNotificationListeners";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { useReminderPrompt } from "@/hooks/useReminderPrompt";
import { useSharedPlanStatusPolling } from "@/hooks/useSharedPlanStatusPolling";
import { useCrypto } from "@/lib/crypto/CryptoProvider";
import { logger } from "@/lib/logger";
import { deleteRecoveryDocument } from "@/lib/recoveryDocumentFile";
import {
  SAVE_RETRY_DELAY_MS,
  canSavePendingContact,
  claimPendingContactSave,
  settlePendingContactSave,
} from "@/lib/pendingContact";

// Expo Router layout setting (docs: /router/advanced/router-settings).
// - `anchor` is the screen placed at the bottom of this stack when the app
//   opens from a deep link straight to a screen inside it.
// - Without it, an email link to Backup Contacts opens that screen alone,
//   with no back arrow. With it, the tabs sit underneath and back goes Home.
// - Deep links only: normal in-app navigation is unchanged.
// - "unstable_" is Expo's name for it; it's unsupported only with async routes,
//   which this app doesn't use.
export const unstable_settings = { anchor: "(tabs)" };

// Custom header that doesn't add safe area inset (our parent Header handles it)
// Supports custom options: headerDescription for subtitle text
function StackHeader({ navigation, options, back }: NativeStackHeaderProps) {
  const title = typeof options.title === "string" ? options.title : "";
  // Access custom description option (cast to access custom properties)
  const description = (options as { headerDescription?: string })
    .headerDescription;

  return (
    <View style={headerStyles.container}>
      {back && (
        <Pressable
          onPress={navigation.goBack}
          style={({ pressed }) => [
            headerStyles.backButton,
            pressed && headerStyles.backButtonPressed,
          ]}
          hitSlop={8}
        >
          <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
        </Pressable>
      )}
      <View style={headerStyles.titleContainer}>
        <Text style={headerStyles.title} numberOfLines={2}>
          {title}
        </Text>
        {description && (
          <Text style={headerStyles.description} numberOfLines={2}>
            {description}
          </Text>
        )}
      </View>
      {back &&
        (options.headerRight ? (
          options.headerRight({ canGoBack: !!back })
        ) : (
          <View style={headerStyles.spacer} />
        ))}
    </View>
  );
}

const headerStyles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    backgroundColor: colors.background,
  },
  backButton: {
    padding: spacing.xs,
    borderRadius: 8,
    marginRight: spacing.xs,
  },
  backButtonPressed: {
    backgroundColor: colors.surfaceSecondary,
  },
  titleContainer: {
    flex: 1,
    alignItems: "center",
  },
  title: {
    fontFamily: typography.fontFamily.serifSemiBold,
    fontSize: typography.sizes.titleLarge,
    color: colors.textPrimary,
    textAlign: "center",
  },
  description: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    textAlign: "center",
    // marginTop: spacing.xs,
  },
  spacer: {
    width: 32,
  },
});

/**
 * Auth guard — absorbs Clerk's ~45-second token refresh re-renders.
 *
 * Clerk's useAuth() re-renders on every JWT refresh (~45s). By isolating it
 * here and memoizing AppContent, the rest of the tree only re-renders when
 * isSignedIn actually changes (sign-in / sign-out).
 */
export default function AppLayout() {
  const { isSignedIn } = useAuth();

  if (!isSignedIn) {
    return <Redirect href="/(auth)" />;
  }

  return <AppContent />;
}

const AppContent = React.memo(function AppContent() {
  const { pendingContact } = useOnboardingContext();
  const {
    planId,
    isViewingSharedPlan,
    isLoading: isPlanLoading,
    hasLoadedOwnedPlans,
    error: planError,
    refetch: refetchPlan,
  } = usePlan();
  const entitlements = useEntitlements();

  // An account with no plan: create the one chosen during sign-up, or get
  // this device ready and let the user choose (see PlansOverview).
  const firstPlanSetup = useFirstPlanSetup();

  // Guard against revoked shared plan access
  useAccessRevocationGuard();
  useSharedPlanStatusPolling();

  // Initialize push notification listeners and auto-register token
  usePushNotifications();
  useNotificationListeners();

  // The recovery PDF has the words in plain text. It can outlive its screen:
  // on Android, or if the app closed with the words showing.
  useEffect(() => {
    try {
      deleteRecoveryDocument();
    } catch (err) {
      logger.error("E2EE: Failed to delete a leftover recovery PDF", err);
    }
  }, []);

  // Sync device timezone with backend once per app launch (fire-and-forget)
  const { preferences: preferencesService } = useApi();
  const timezoneSynced = useRef(false);
  useEffect(() => {
    if (timezoneSynced.current) return;
    timezoneSynced.current = true;
    const tz = Localization.getCalendars()[0]?.timeZone ?? "UTC";
    preferencesService.updateTimezone(tz).catch((err) => {
      logger.info("Timezone sync failed (non-critical)", err);
    });
  }, [preferencesService]);

  // Accept any pending invitation that was stored before auth redirect
  usePendingInvitation();

  // Migrate pre-E2EE data with user-facing modal (temporary — remove after all users migrated)
  const {
    phase: migrationPhase,
    progress: migrationProgress,
    retry: retryMigration,
    dismiss: dismissMigration,
  } = useAutoMigration();
  const migrationModalRef = useRef<EncryptionMigrationModalRef>(null);

  // Soft reminder prompt — show after user starts a section and returns
  const { data: userPrefs } = usePreferences();
  const {
    shouldShowPrompt: showReminderPrompt,
    acceptPrompt: acceptReminderPrompt,
    dismissPrompt: dismissReminderPrompt,
  } = useReminderPrompt(userPrefs?.notifications?.reminders?.enabled);

  // Access crypto context for recovery detection, and to wait for a new
  // plan's key before saving to it
  const crypto = useCrypto();
  const isPlanKeyReady = crypto.isActivePlanReady;

  const [menuVisible, setMenuVisible] = useState(false);

  // Create entry mutation for saving onboarding contact. No automatic retry:
  // a retry would skip the checks below, and the key or the plan on screen
  // can change between attempts.
  const createContactMutation = useCreateEntry("contacts.primary", {
    retry: false,
  });
  // Bumped a while after a failed save, to run the checks below again
  const [contactSaveRetries, setContactSaveRetries] = useState(0);
  const contactSaveRetryTimer = useRef<ReturnType<typeof setTimeout>>(null);
  useEffect(
    () => () => {
      if (contactSaveRetryTimer.current) {
        clearTimeout(contactSaveRetryTimer.current);
      }
    },
    [],
  );

  // Save the contact typed during onboarding on the plan onboarding asked
  // for, once that plan is open and its key is ready (a save without the
  // key is refused). Any other plan is left alone: the account may be an
  // existing one that signed in from the sign-up screen, or the user may
  // have started a different plan after the first try failed.
  const createContact = createContactMutation.mutateAsync;
  const onboardingPlanId = firstPlanSetup.createdPlanId;
  useEffect(() => {
    if (
      !pendingContact ||
      !planId ||
      !canSavePendingContact({
        planId,
        onboardingPlanId,
        isViewingSharedPlan,
        isPlanKeyReady,
      })
    ) {
      return;
    }
    // One save at a time, also across remounts of this screen.
    const entryId = claimPendingContactSave(pendingContact, randomUUID);
    if (!entryId) return;

    // Combine firstName and lastName for the Contact type
    const fullName =
      `${pendingContact.firstName} ${pendingContact.lastName}`.trim();

    createContact({
      id: entryId,
      expectedPlanId: planId,
      title: fullName,
      notes: undefined,
      completionStatus: "draft",
      metadata: {
        firstName: pendingContact.firstName,
        lastName: pendingContact.lastName,
        relationship: pendingContact.relationship,
        phone: pendingContact.phone || "",
        email: pendingContact.email,
        // A caregiver can name a backup contact instead of the lead one.
        isPrimary: pendingContact.role !== "backup",
      },
      metadataSchema: CONTACT_METADATA_SCHEMA,
    })
      .then(() => {
        settlePendingContactSave(pendingContact, true);
        // TanStack Query handles cache invalidation automatically
      })
      .catch((error) => {
        logger.error("Couldn't save the contact from onboarding", error);
        // The contact stays held. Check again in a while; the claim above
        // stops after MAX_SAVE_ATTEMPTS.
        settlePendingContactSave(pendingContact, false);
        contactSaveRetryTimer.current = setTimeout(
          () => setContactSaveRetries((count) => count + 1),
          SAVE_RETRY_DELAY_MS,
        );
      });
  }, [
    pendingContact,
    planId,
    onboardingPlanId,
    isViewingSharedPlan,
    isPlanKeyReady,
    createContact,
    contactSaveRetries,
  ]);

  // Show loading while plan is being fetched
  if ((isPlanLoading && !planId) || entitlements.isLoading) {
    return <Loader branded />;
  }

  // Hold the app back while the first plan is created, or while this device
  // gets its key: a plan created before the key is registered would have no
  // copy of its key for this device.
  if (
    firstPlanSetup.status === "creating" ||
    firstPlanSetup.isPreparingDevice
  ) {
    return <Loader branded />;
  }

  // Redirect to recovery screen if user needs key recovery.
  // Wait for crypto queries to settle first — during post-recovery invalidation,
  // hasKeysQuery briefly stays false while refetching, which would cause a
  // false-positive redirect back to recovery and trigger duplicate API calls.
  if (crypto.needsRecovery && !crypto.isLoading) {
    return <Redirect href="/settings/recovery" />;
  }

  // Show error screen if plan failed to load.
  // Two cases: (1) the owned plans never loaded, or (2) auth error (token
  // expired after idle): a stale plan may still be here, but every query
  // will fail.
  // An account that owns no plan and has loaded that fact keeps its welcome
  // list (header, menu, shared plans) when a later refresh fails.
  const isAuthError =
    planError instanceof ApiClientError && planError.statusCode === 401;
  if (planError && (!hasLoadedOwnedPlans || isAuthError)) {
    logger.error("Plan failed to load", planError, {
      hasCachedPlanId: !!planId,
      isAuthError: String(isAuthError),
    });
    return (
      <ErrorScreen
        isOffline={!onlineManager.isOnline()}
        onRetry={refetchPlan}
        errorDetail={__DEV__ ? planError.message : undefined}
      />
    );
  }

  // The owned plans have never loaded, without an error: the first fetch is
  // paused (the device is offline, so the query reports neither loading nor
  // a failure) or hasn't started. Wait here; the app below would show the
  // welcome list, as if the account owned no plan.
  if (!hasLoadedOwnedPlans && !isViewingSharedPlan) {
    return onlineManager.isOnline() ? (
      <Loader branded />
    ) : (
      <ErrorScreen isOffline onRetry={refetchPlan} />
    );
  }

  return (
    <FirstPlanSetupContext.Provider value={firstPlanSetup}>
      <View style={styles.container}>
        <Header onMenuPress={() => setMenuVisible(true)} />
        <Menu visible={menuVisible} onClose={() => setMenuVisible(false)} />
        <ReminderEnablePrompt
          shouldShowPrompt={showReminderPrompt}
          onAccept={acceptReminderPrompt}
          onDismiss={dismissReminderPrompt}
        />
        <EncryptionMigrationModal
          ref={migrationModalRef}
          phase={migrationPhase}
          progress={migrationProgress}
          onRetry={retryMigration}
          onDismiss={dismissMigration}
        />
        <View style={styles.content}>
          <Stack
            screenOptions={{
              // Use custom header to avoid native safe area handling
              header: StackHeader,
              contentStyle: {
                backgroundColor: colors.background,
              },
            }}
          >
            <Stack.Screen
              name="(tabs)"
              options={{
                headerShown: false,
              }}
            />
            <Stack.Screen
              name="index"
              options={{
                headerShown: false,
              }}
            />
            <Stack.Screen
              name="vault/[sectionId]/index"
              options={{
                title: "",
              }}
            />
            <Stack.Screen
              name="vault/[sectionId]/[taskId]/index"
              options={{
                title: "",
              }}
            />
            <Stack.Screen
              name="vault/[sectionId]/[taskId]/[entryId]"
              options={{
                title: "",
              }}
            />
            <Stack.Screen
              name="wishes/[sectionId]/index"
              options={{
                title: "",
              }}
            />
            <Stack.Screen
              name="wishes/[sectionId]/[taskId]/index"
              options={{
                title: "",
              }}
            />
            <Stack.Screen
              name="legacy/[sectionId]/index"
              options={{
                title: "",
              }}
            />
            <Stack.Screen
              name="legacy/[sectionId]/[taskId]/index"
              options={{
                title: "",
              }}
            />
            <Stack.Screen
              name="legacy/[sectionId]/[taskId]/[entryId]"
              options={{
                title: "",
              }}
            />
            <Stack.Screen
              name="legacy/[sectionId]/[taskId]/record"
              options={{
                presentation: "fullScreenModal",
                headerShown: false,
                animation: "slide_from_bottom",
              }}
            />
            <Stack.Screen
              name="plans/new"
              options={{
                title: "Add a Person",
              }}
            />
            <Stack.Screen
              name="plans/[planId]/index"
              options={{
                title: "Plan",
              }}
            />
            <Stack.Screen
              name="plans/[planId]/edit"
              options={{
                title: "Edit Plan",
              }}
            />
            <Stack.Screen
              name="family/contacts/new"
              options={{
                title: "Add Trusted Contact",
              }}
            />
            <Stack.Screen
              name="family/contacts/[contactId]"
              options={{
                title: "Trusted Contact",
              }}
            />
          </Stack>
        </View>
      </View>
    </FirstPlanSetupContext.Provider>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flex: 1,
  },
});
