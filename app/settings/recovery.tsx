/**
 * Recovery Prompt Screen
 *
 * Full-screen interception when the user needs key recovery.
 * Shown when a returning user signs in on a device without local encryption keys.
 *
 * If escrow (Legacy Made Recovery) is enabled, recovery is attempted automatically
 * on mount — the user never sees this screen in the happy path. If escrow isn't
 * configured or fails, the manual options (offline document, device linking) are shown.
 *
 * With several owned plans, each plan has its own key and a backup may cover
 * only some of them:
 * - The screen is shown for the owned plan that is open and locked.
 * - A recovery can succeed and still leave that plan locked. The screen then
 *   says so, keeps the other methods on offer, and lets the user open a plan
 *   that is unlocked on this device instead.
 *
 * Opened from My Devices with `?reason=deactivated`, it is the way back for
 * a device whose key the server deactivated:
 * - The device may already unlock every plan, so the screen doesn't leave
 *   when it finds nothing locked.
 * - Nothing is tried for the person. Each method registers a new device
 *   key, and a deactivated device only does that when they choose one.
 */

import { useApi } from "@/api/useApi";
import { EncryptionBadge } from "@/components/ui/EncryptionBadge";
import { colors, spacing, typography } from "@/constants/theme";
import { usePlan } from "@/data/PlanProvider";
import { useCrypto } from "@/lib/crypto/CryptoProvider";
import { requestLinkReceiveStart } from "@/lib/linkReceiveStart";
import {
  isDeviceKeyDeactivated,
  resolveOwnedPlanDEKs,
} from "@/lib/crypto/planKeys";
import { logger } from "@/lib/logger";
import { getOwnedPlanName } from "@/lib/planDisplay";
import {
  SIGN_OUT_OFFLINE_MESSAGE,
  useIsOfflineForSignOut,
  useSignOut,
} from "@/hooks/useSignOut";
import { useAuth, useUser } from "@clerk/expo";
import { Ionicons } from "@expo/vector-icons";
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

interface RecoveryOptionProps {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
  onPress: () => void;
}

function RecoveryOption({
  icon,
  title,
  description,
  onPress,
}: RecoveryOptionProps) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.optionCard,
        pressed && styles.optionCardPressed,
      ]}
      onPress={onPress}
    >
      <View style={styles.optionIcon}>
        <Ionicons name={icon} size={24} color={colors.primary} />
      </View>
      <View style={styles.optionContent}>
        <Text style={styles.optionTitle}>{title}</Text>
        <Text style={styles.optionDescription}>{description}</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
    </Pressable>
  );
}

type AutoRecoveryState =
  | "checking" // Checking if escrow is available
  | "recovering" // Escrow found, attempting auto-recovery
  | "failed" // Escrow recovery failed
  | "manual"; // No escrow — show manual options

/**
 * A sign-out link that shows a spinner and ignores taps while signing out,
 * with the offline notice under it when sign-out was refused.
 */
function SignOutLink({
  label,
  signingOut,
  offline,
  onPress,
}: {
  label: string;
  signingOut: boolean;
  offline: boolean;
  onPress: () => void;
}) {
  return (
    <>
      <Pressable
        onPress={onPress}
        disabled={signingOut}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={signingOut ? "Signing out" : label}
        accessibilityState={{ busy: signingOut, disabled: signingOut }}
        style={styles.signOutButton}
      >
        {signingOut ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : (
          <Text style={styles.signOutLink}>{label}</Text>
        )}
      </Pressable>
      {offline && (
        <Text style={styles.signOutNotice} accessibilityLiveRegion="polite">
          {SIGN_OUT_OFFLINE_MESSAGE}
        </Text>
      )}
    </>
  );
}

export default function RecoveryScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { recoverFromEscrow, completeRecovery } = useCrypto();
  const { keys, entries, wishes, messages } = useApi();
  const {
    ownedPlans,
    activeOwnedPlan,
    oldestOwnedPlanId,
    switchToOwnedPlan,
    isLoading: isPlanLoading,
    hasLoadedOwnedPlans,
  } = usePlan();
  const { userId } = useAuth();
  const { reason } = useLocalSearchParams<{ reason?: string }>();
  // Setting up a deactivated device again, started from My Devices
  const isSettingUpAgain = reason === "deactivated";

  const { user } = useUser();
  const signOutAndCleanUp = useSignOut();

  const ownedPlanIds = useMemo(
    () => ownedPlans.map((plan) => plan.id),
    [ownedPlans],
  );
  // The owned plan that is open, which is the one this screen is shown for
  const openPlanId = activeOwnedPlan?.id ?? null;

  const [autoState, setAutoState] = useState<AutoRecoveryState>("checking");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // Owned plans that have a recovery document copy (null: couldn't check)
  const [recoveryDocPlanIds, setRecoveryDocPlanIds] = useState<string[] | null>(
    [],
  );
  // Owned plans this device can unlock
  const [unlockedPlanIds, setUnlockedPlanIds] = useState<string[]>([]);
  // Whether Legacy Made recovery (escrow) holds a copy of an owned plan
  // (null: couldn't check)
  const [hasEscrowCopy, setHasEscrowCopy] = useState<boolean | null>(false);
  // True when the server deactivated this device's key. Recovery then never
  // starts by itself: the person picks a method, as in setting up again.
  const [isDeviceDeactivated, setIsDeviceDeactivated] = useState(false);
  // True when escrow recovery worked here but left the open plan locked
  const [escrowMissedOpenPlan, setEscrowMissedOpenPlan] = useState(false);
  const attemptedRef = useRef(false);
  const isScreenFocused = useIsFocused();

  const userEmail = user?.primaryEmailAddress?.emailAddress;

  // Sign-out can take a few seconds (push token cleanup first): show progress
  // on the link. Repeat taps reuse the running sign-out (see useSignOut).
  const [signingOut, setSigningOut] = useState(false);
  const [signOutRefused, setSignOutRefused] = useState(false);
  const isOffline = useIsOfflineForSignOut();
  // The notice clears by itself once the connection is back
  const signOutOffline = signOutRefused && isOffline;
  const handleSignOut = useCallback(async () => {
    setSigningOut(true);
    setSignOutRefused(false);
    // On success this screen unmounts (the settings layout redirects)
    const result = await signOutAndCleanUp();
    if (result === "signed_out") return;
    setSigningOut(false);
    setSignOutRefused(result === "offline");
  }, [signOutAndCleanUp]);

  /**
   * Find which owned plans this device can unlock right now.
   * @returns their plan ids
   * @throws when the server can't be reached
   */
  const findUnlockedPlanIds = useCallback(async (): Promise<string[]> => {
    if (!userId) return [];
    const deks = await resolveOwnedPlanDEKs({
      userId,
      planIds: ownedPlanIds,
      oldestPlanId: oldestOwnedPlanId,
      keys,
      content: { entries, wishes, messages },
    });
    return [...deks.keys()];
  }, [
    userId,
    ownedPlanIds,
    oldestOwnedPlanId,
    keys,
    entries,
    wishes,
    messages,
  ]);

  const attemptEscrowRecovery = useCallback(async () => {
    setAutoState("recovering");
    setErrorMessage(null);

    try {
      // Step 1: recover every owned plan that has an escrow copy.
      const success = await recoverFromEscrow();
      if (!success) {
        setErrorMessage(
          "We couldn\u2019t restore your key automatically. Please try again or use one of the options below.",
        );
        setAutoState("failed");
        return;
      }

      // Step 2: wait for key queries to refetch and resolve before navigating.
      // Without this, the app layout's needsRecovery guard may still see
      // stale hasKeysQuery.data === false and redirect back here.
      await completeRecovery();

      // Step 3: escrow may not have covered the plan that is open. Going to
      // the app then would only bounce back to this screen, so stay and say
      // what happened.
      const unlocked = await findUnlockedPlanIds();
      if (openPlanId && !unlocked.includes(openPlanId)) {
        setUnlockedPlanIds(unlocked);
        setEscrowMissedOpenPlan(true);
        setAutoState("manual");
        return;
      }

      router.replace("/(app)");
    } catch (err) {
      logger.error("E2EE: Automatic recovery failed", err);
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "An unexpected error occurred during recovery.",
      );
      setAutoState("failed");
    }
  }, [
    recoverFromEscrow,
    completeRecovery,
    findUnlockedPlanIds,
    openPlanId,
    router,
  ]);

  useEffect(() => {
    if (attemptedRef.current || isPlanLoading) return;
    // Not while another screen is open over this one (the person is entering
    // recovery words, or linking): the check can start Legacy Made recovery
    // by itself, which must not run beside the method they chose. It runs
    // when they come back.
    if (!isScreenFocused) return;
    // The plan list failed to load, so which copies belong to the person's
    // plans can't be told. Offer every option; the check runs if it loads.
    if (!hasLoadedOwnedPlans) {
      setRecoveryDocPlanIds(null);
      setHasEscrowCopy(null);
      setAutoState("manual");
      return;
    }
    attemptedRef.current = true;
    setAutoState("checking");

    async function checkAndRecover() {
      try {
        // Step 1: the backup copies that exist for the user's plans.
        const dekRecords = await keys.listDeks();
        const ownedPlanCopies = dekRecords.filter((record) =>
          ownedPlanIds.includes(record.planId),
        );

        // Step 2: the plans this device already unlocks (after an earlier
        // recovery that didn't cover every plan, for example).
        const unlocked = await findUnlockedPlanIds();
        setUnlockedPlanIds(unlocked);
        setRecoveryDocPlanIds(
          ownedPlanCopies
            .filter((record) => record.dekType === "recovery")
            .map((record) => record.planId),
        );

        // A deactivated device being set up again: stay, and leave the
        // choice of method to the person.
        if (isSettingUpAgain) {
          setHasEscrowCopy(
            ownedPlanCopies.some((record) => record.dekType === "escrow"),
          );
          setAutoState("manual");
          return;
        }

        // Step 3: the open plan turned out to be unlocked (its key reached
        // this device in the meantime), so there is nothing to recover.
        if (openPlanId && unlocked.includes(openPlanId)) {
          await completeRecovery();
          router.replace("/(app)");
          return;
        }

        // Step 4: what escrow could still unlock here.
        const escrowCanUnlockMore = ownedPlanCopies.some(
          (record) =>
            record.dekType === "escrow" && !unlocked.includes(record.planId),
        );

        // Step 5: a device whose key the server deactivated doesn't recover
        // by itself, since that registers a new key for it. Escrow becomes
        // one of the options the person can pick.
        if (userId && (await isDeviceKeyDeactivated(userId, keys))) {
          setIsDeviceDeactivated(true);
          setHasEscrowCopy(escrowCanUnlockMore);
          setAutoState("manual");
          return;
        }

        // Step 6: try escrow by itself when it can unlock a plan that is
        // still locked. Skipped once escrow has given all it has, so coming
        // back to this screen doesn't repeat it.
        if (escrowCanUnlockMore) {
          await attemptEscrowRecovery();
        } else {
          setAutoState("manual");
        }
      } catch (error) {
        // The copies, or this device's key, couldn't be checked: fall through
        // to the manual options. The recovery document and Legacy Made
        // recovery are both offered, since neither can be ruled out.
        logger.error("E2EE: Couldn't check the recovery options", error);
        setRecoveryDocPlanIds(null);
        setHasEscrowCopy(null);
        setAutoState("manual");
      }
    }

    checkAndRecover();
  }, [
    keys,
    isPlanLoading,
    isScreenFocused,
    hasLoadedOwnedPlans,
    userId,
    isSettingUpAgain,
    ownedPlanIds,
    openPlanId,
    findUnlockedPlanIds,
    completeRecovery,
    attemptEscrowRecovery,
    router,
  ]);

  // ── What to show ─────────────────────────────────────────────────────

  // An account with one plan reads exactly as it did before plans had names.
  const hasSeveralPlans = ownedPlans.length > 1;
  const openPlanName = activeOwnedPlan
    ? getOwnedPlanName(activeOwnedPlan)
    : null;

  // The recovery document is offered when it can open a plan that is still
  // locked here, or when that couldn't be checked. A device being set up
  // again may have nothing locked, so there any document copy will do.
  const hasRecoveryDoc =
    recoveryDocPlanIds === null ||
    recoveryDocPlanIds.some(
      (planId) => isSettingUpAgain || !unlockedPlanIds.includes(planId),
    );

  // Legacy Made recovery is one of the options when it didn't run by itself:
  // the device is being set up again or its key was deactivated (and escrow
  // has a copy), or what exists couldn't be checked.
  const offersEscrow =
    hasEscrowCopy === null ||
    (hasEscrowCopy && (isSettingUpAgain || isDeviceDeactivated));

  // Other owned plans that are unlocked on this device while the open one
  // isn't: a recovery didn't include the open plan, or the plan was added
  // on another device (a new plan's key stays on the device that made it
  // until this one links or recovers).
  const plansReadyToOpen = ownedPlans.filter(
    (plan) => plan.id !== openPlanId && unlockedPlanIds.includes(plan.id),
  );
  const openPlanLeftOut =
    !isSettingUpAgain &&
    hasSeveralPlans &&
    openPlanName !== null &&
    plansReadyToOpen.length > 0;
  const leftOutNotice = !openPlanLeftOut
    ? null
    : escrowMissedOpenPlan
      ? `Legacy Made recovery didn\u2019t include ${openPlanName}. You can restore it another way below, or open a plan that\u2019s ready on this device.`
      : `${openPlanName} isn\u2019t on this device yet. You can restore it below, or open a plan that\u2019s ready on this device.`;

  /** Open another owned plan, one this device can already unlock. */
  const handleOpenPlan = (planId: string) => {
    switchToOwnedPlan(planId);
    router.replace("/(app)");
  };

  // Show loading state while checking/recovering
  if (autoState === "checking" || autoState === "recovering") {
    return (
      <View
        style={[
          styles.container,
          styles.loadingContainer,
          { paddingTop: insets.top + spacing.xxl },
        ]}
      >
        <Image
          source={require("@/assets/images/muted-green-circle-logo.png")}
          style={styles.logo}
          resizeMode="contain"
        />
        <Text style={styles.brandName}>Legacy Made</Text>
        <ActivityIndicator
          size="large"
          color={colors.primary}
          style={styles.spinner}
        />
        <Text style={styles.loadingText}>
          {autoState === "checking"
            ? "Checking your account\u2026"
            : "Restoring access\u2026"}
        </Text>
        {userEmail && (
          <View style={styles.signOutFooter}>
            <Text style={styles.signedInAs}>Signed in as {userEmail}</Text>
            <SignOutLink
              label="Not you? Sign out"
              signingOut={signingOut}
              offline={signOutOffline}
              onPress={handleSignOut}
            />
          </View>
        )}
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: insets.top + spacing.xxl,
          paddingBottom: insets.bottom + spacing.xl,
        },
      ]}
    >
      <View style={styles.header}>
        <Image
          source={require("@/assets/images/muted-green-circle-logo.png")}
          style={styles.logo}
          resizeMode="contain"
        />
        <Text style={styles.brandName}>Legacy Made</Text>
        <Text style={styles.heading}>
          {isSettingUpAgain ? "Set Up This Device Again" : "Welcome Back"}
        </Text>
        {isSettingUpAgain ? (
          <Text style={styles.body}>
            This device was deactivated. Choose how you’d like to set it up
            again.
          </Text>
        ) : hasSeveralPlans && openPlanName ? (
          <Text style={styles.body}>
            {openPlanName} isn&apos;t available on this device yet. Choose how
            you&apos;d like to restore access.
          </Text>
        ) : (
          <Text style={styles.body}>
            This device doesn&apos;t have access to your encrypted information
            yet. Choose how you&apos;d like to restore access.
          </Text>
        )}
        <EncryptionBadge variant="subtle" />
      </View>

      {autoState === "failed" && errorMessage && (
        <View style={styles.errorSection}>
          <View style={styles.errorCard}>
            <Ionicons name="alert-circle" size={16} color={colors.error} />
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
          <Pressable
            style={styles.retryButton}
            onPress={() => attemptEscrowRecovery()}
          >
            <Ionicons name="refresh" size={18} color="#FFFFFF" />
            <Text style={styles.retryButtonText}>Try Again</Text>
          </Pressable>
        </View>
      )}

      {leftOutNotice && (
        <View style={styles.noticeCard}>
          <Ionicons
            name="information-circle-outline"
            size={20}
            color={colors.primary}
          />
          <Text style={styles.noticeText}>{leftOutNotice}</Text>
        </View>
      )}

      {offersEscrow && (
        <RecoveryOption
          icon="shield-checkmark-outline"
          title="Use Legacy Made Recovery"
          description="Restore access with the backup Legacy Made keeps for your account"
          onPress={() => router.push("/settings/recover-escrow" as never)}
        />
      )}

      {hasRecoveryDoc && (
        <RecoveryOption
          icon="document-text-outline"
          title="Recover from Recovery Document"
          description="Use the recovery document you saved when you set up your account"
          onPress={() => router.push("/settings/recover-document" as never)}
        />
      )}

      <RecoveryOption
        icon="phone-portrait-outline"
        title="Link from Another Device"
        description="If you have another phone or tablet that's already set up"
        onPress={() => {
          // The person chose linking, so the screen may start by itself
          requestLinkReceiveStart();
          router.push("/settings/device-linking?mode=receive" as never);
        }}
      />

      {openPlanLeftOut &&
        plansReadyToOpen.map((plan) => (
          <RecoveryOption
            key={plan.id}
            icon="folder-open-outline"
            title={`Open ${getOwnedPlanName(plan)}`}
            description={"It\u2019s ready on this device"}
            onPress={() => handleOpenPlan(plan.id)}
          />
        ))}

      <View style={styles.signOutFooter}>
        {isSettingUpAgain ? (
          // Opened over My Devices, so there is a screen to go back to
          <Pressable
            onPress={() => router.back()}
            hitSlop={8}
            accessibilityRole="button"
            style={styles.signOutButton}
          >
            <Text style={styles.signOutLink}>Not now</Text>
          </Pressable>
        ) : userEmail ? (
          <>
            <Text style={styles.signedInAs}>Signed in as {userEmail}</Text>
            <SignOutLink
              label="Not you? Sign out"
              signingOut={signingOut}
              offline={signOutOffline}
              onPress={handleSignOut}
            />
          </>
        ) : (
          <SignOutLink
            label="Back to login"
            signingOut={signingOut}
            offline={signOutOffline}
            onPress={handleSignOut}
          />
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  loadingContainer: {
    alignItems: "center",
    justifyContent: "center",
  },
  header: {
    alignItems: "center",
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  logo: {
    width: 64,
    height: 64,
    marginBottom: spacing.xs,
  },
  brandName: {
    fontFamily: "LibreBaskerville_600SemiBold",
    fontSize: typography.sizes.titleLarge,
    color: colors.textPrimary,
    textAlign: "center",
  },
  heading: {
    fontFamily: "LibreBaskerville_600SemiBold",
    fontSize: typography.sizes.displayMedium,
    color: colors.textPrimary,
    textAlign: "center",
    marginTop: spacing.sm,
  },
  body: {
    fontFamily: "DMSans_400Regular",
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
    textAlign: "center",
    lineHeight: typography.sizes.body * typography.lineHeights.relaxed,
    paddingHorizontal: spacing.md,
  },
  spinner: {
    marginTop: spacing.xl,
  },
  loadingText: {
    fontFamily: "DMSans_400Regular",
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
    marginTop: spacing.md,
  },
  errorSection: {
    gap: spacing.sm,
  },
  errorCard: {
    flexDirection: "row",
    gap: spacing.sm,
    backgroundColor: `${colors.error}10`,
    borderRadius: 12,
    padding: spacing.md,
    alignItems: "center",
  },
  errorText: {
    flex: 1,
    fontFamily: "DMSans_400Regular",
    fontSize: typography.sizes.bodySmall,
    color: colors.error,
  },
  noticeCard: {
    flexDirection: "row",
    gap: spacing.sm,
    backgroundColor: `${colors.primary}08`,
    borderRadius: 12,
    padding: spacing.md,
    alignItems: "flex-start",
  },
  noticeText: {
    flex: 1,
    fontFamily: "DMSans_400Regular",
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.relaxed,
  },
  retryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: 25,
    height: 44,
  },
  retryButtonText: {
    fontFamily: "DMSans_600SemiBold",
    fontSize: typography.sizes.body,
    color: "#FFFFFF",
  },
  optionCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: spacing.lg,
    gap: spacing.md,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  optionCardPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.98 }],
  },
  optionIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: `${colors.primary}10`,
    alignItems: "center",
    justifyContent: "center",
  },
  optionContent: {
    flex: 1,
  },
  optionTitle: {
    fontFamily: "DMSans_600SemiBold",
    fontSize: typography.sizes.titleMedium,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  optionDescription: {
    fontFamily: "DMSans_400Regular",
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.normal,
  },
  signOutFooter: {
    alignItems: "center",
    gap: spacing.xs,
    marginTop: spacing.xl,
  },
  signOutNotice: {
    fontFamily: "DMSans_400Regular",
    fontSize: typography.sizes.bodySmall,
    color: colors.error,
    textAlign: "center",
  },
  signedInAs: {
    fontFamily: "DMSans_400Regular",
    fontSize: typography.sizes.bodySmall,
    color: colors.textTertiary,
  },
  signOutButton: {
    minHeight: 44,
    paddingHorizontal: spacing.sm,
    justifyContent: "center",
  },
  signOutLink: {
    fontFamily: "DMSans_600SemiBold",
    fontSize: typography.sizes.bodySmall,
    color: colors.primary,
  },
});
