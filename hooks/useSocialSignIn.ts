import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Animated } from "react-native";

import { useOnboardingContext } from "@/data/OnboardingContext";
import { logger } from "@/lib/logger";
import { buildPendingContact, getNewAccountUserId } from "@/lib/pendingContact";
import type { StartAppleAuthenticationFlowReturnType } from "@clerk/expo/apple";
import type { StartGoogleAuthenticationFlowReturnType } from "@clerk/expo/google";

type SocialAuthResult =
  | StartGoogleAuthenticationFlowReturnType
  | StartAppleAuthenticationFlowReturnType;

/**
 * Shared hook for social sign-in buttons (Apple, Google).
 * Handles loading state, spinner animation, auth flow, and error handling.
 *
 * When the flow creates a new account, the contact typed in onboarding is
 * handed over for it, as the email sign-up does on its verification screen.
 */
export function useSocialSignIn(
  startFlow: () => Promise<SocialAuthResult>,
  options: {
    /** Error codes that indicate the user cancelled (silently dismissed). */
    cancelCodes: string[];
    /** Display name for error alerts. */
    providerName: string;
  },
) {
  const router = useRouter();
  const {
    contactFirstName,
    contactLastName,
    contactRelationship,
    contactPhone,
    contactEmail,
    setPendingContact,
  } = useOnboardingContext();
  const [isLoading, setIsLoading] = useState(false);
  const spinnerOpacity = useRef(new Animated.Value(0)).current;
  const spinnerWidth = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(spinnerOpacity, {
        toValue: isLoading ? 1 : 0,
        duration: 200,
        useNativeDriver: false,
      }),
      Animated.timing(spinnerWidth, {
        toValue: isLoading ? 24 : 0,
        duration: 200,
        useNativeDriver: false,
      }),
    ]).start();
  }, [isLoading, spinnerOpacity, spinnerWidth]);

  const handleSignIn = useCallback(async () => {
    if (isLoading) return;
    setIsLoading(true);

    try {
      const result = await startFlow();
      const { createdSessionId, setActive } = result;

      if (createdSessionId && setActive) {
        // A new account takes the contact typed in onboarding with it.
        // Signing in to an existing account doesn't: its plan already has
        // the contacts its owner chose.
        const newAccountUserId = getNewAccountUserId(result);
        const contact = buildPendingContact({
          contactFirstName,
          contactLastName,
          contactRelationship,
          contactPhone,
          contactEmail,
        });
        if (newAccountUserId && contact) {
          setPendingContact(contact, newAccountUserId);
        }

        await setActive({ session: createdSessionId });
        router.replace("/");
      }
    } catch (err: unknown) {
      const code =
        err != null &&
        typeof err === "object" &&
        "code" in err &&
        typeof (err as Record<string, unknown>).code === "string"
          ? ((err as Record<string, unknown>).code as string)
          : undefined;

      if (code && options.cancelCodes.includes(code)) {
        setIsLoading(false);
        return;
      }

      // Log the full error for debugging, but show a generic message to users
      logger.error(`${options.providerName} sign-in failed`, err);
      Alert.alert(
        "Sign-In Unavailable",
        `We couldn't complete ${options.providerName} sign-in right now. Please try again or use another sign-in method.`,
      );
    } finally {
      setIsLoading(false);
    }
  }, [
    isLoading,
    startFlow,
    options.cancelCodes,
    options.providerName,
    router,
    contactFirstName,
    contactLastName,
    contactRelationship,
    contactPhone,
    contactEmail,
    setPendingContact,
  ]);

  return {
    isLoading,
    handleSignIn,
    spinnerOpacity,
    spinnerWidth,
  };
}
