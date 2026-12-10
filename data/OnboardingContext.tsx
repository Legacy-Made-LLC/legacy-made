import { useAuth } from "@clerk/expo";
import React, {
  createContext,
  ReactNode,
  useContext,
  useState,
  useSyncExternalStore,
} from "react";

import { useGlobalStorageValue, useKeyValue } from "@/contexts/KeyValueContext";
import { logger } from "@/lib/logger";
import {
  clearPendingContact,
  getHeldPendingContact,
  holdPendingContact,
  pendingContactFor,
  subscribeToPendingContact,
} from "@/lib/pendingContact";

const ONBOARDING_COMPLETE_KEY = "legacy_made_onboarding_complete";

export interface PendingContact {
  firstName: string;
  lastName: string;
  relationship: string;
  phone?: string;
  email?: string;
}

interface OnboardingContextType {
  // Onboarding completion state
  hasCompletedInitialOnboarding: boolean;
  setHasCompletedInitialOnboarding: (value: boolean) => void;
  isOnboardingStateLoaded: boolean;

  // The contact typed in onboarding, waiting to be saved on the signed-in
  // account's plan. Null for any account other than the one it was typed
  // for. Held outside this provider (see lib/pendingContact): the provider
  // is remounted at sign-in.
  pendingContact: PendingContact | null;
  /** Hand the contact over at sign-up, for the account just created. */
  setPendingContact: (contact: PendingContact, userId: string) => void;
  clearPendingContact: () => void;

  // Contact form state
  contactFirstName: string;
  setContactFirstName: (value: string) => void;
  contactLastName: string;
  setContactLastName: (value: string) => void;
  contactPhone: string;
  setContactPhone: (value: string) => void;
  contactRelationship: string;
  setContactRelationship: (value: string) => void;
  contactEmail: string;
  setContactEmail: (value: string) => void;

  // Account creation state
  firstName: string;
  setFirstName: (value: string) => void;
  lastName: string;
  setLastName: (value: string) => void;
  userEmail: string;
  setUserEmail: (value: string) => void;

  // OTP state
  otpCode: string;
  setOtpCode: (value: string) => void;

  // Reset onboarding state (for starting over)
  resetOnboardingState: () => void;
}

const OnboardingContext = createContext<OnboardingContextType | undefined>(
  undefined,
);

interface OnboardingProviderProps {
  children: ReactNode;
}

export function OnboardingProvider({ children }: OnboardingProviderProps) {
  const { userId } = useAuth();
  const heldPendingContact = useSyncExternalStore(
    subscribeToPendingContact,
    getHeldPendingContact,
  );
  const pendingContact = pendingContactFor(heldPendingContact, userId);
  const { globalStorage } = useKeyValue();

  // Read from globalStorage — this is a device-level flag, not per-user.
  // Using user-scoped storage breaks because the flag is set before
  // signIn.finalize() (when userId is still null), then userId changes
  // after auth completes, pointing to a different storage instance.
  const hasCompletedInitialOnboarding = useGlobalStorageValue({
    key: ONBOARDING_COMPLETE_KEY,
    get: (s) => s.getBoolean(ONBOARDING_COMPLETE_KEY) || s.getString(ONBOARDING_COMPLETE_KEY) === "true",
  });

  const setHasCompletedInitialOnboarding = (value: boolean) => {
    try {
      globalStorage.set(ONBOARDING_COMPLETE_KEY, value);
    } catch (error) {
      logger.error("Failed to save onboarding state", error);
    }
  };

  // Contact form state
  const [contactFirstName, setContactFirstName] = useState("");
  const [contactLastName, setContactLastName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactRelationship, setContactRelationship] = useState("");
  const [contactEmail, setContactEmail] = useState("");

  // Account creation state
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [userEmail, setUserEmail] = useState("");

  // OTP state
  const [otpCode, setOtpCode] = useState("");

  const resetOnboardingState = () => {
    setContactFirstName("");
    setContactLastName("");
    setContactPhone("");
    setContactRelationship("");
    setContactEmail("");
    setFirstName("");
    setLastName("");
    setUserEmail("");
    setOtpCode("");
  };

  return (
    <OnboardingContext.Provider
      value={{
        hasCompletedInitialOnboarding,
        setHasCompletedInitialOnboarding,
        isOnboardingStateLoaded: true,
        pendingContact,
        setPendingContact: holdPendingContact,
        clearPendingContact,
        contactFirstName,
        setContactFirstName,
        contactLastName,
        setContactLastName,
        contactPhone,
        setContactPhone,
        contactRelationship,
        setContactRelationship,
        contactEmail,
        setContactEmail,
        firstName,
        setFirstName,
        lastName,
        setLastName,
        userEmail,
        setUserEmail,
        otpCode,
        setOtpCode,
        resetOnboardingState,
      }}
    >
      {children}
    </OnboardingContext.Provider>
  );
}

export function useOnboardingContext() {
  const context = useContext(OnboardingContext);
  if (context === undefined) {
    throw new Error(
      "useOnboardingContext must be used within an OnboardingProvider",
    );
  }
  return context;
}
