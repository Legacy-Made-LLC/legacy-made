/**
 * Puts a "Done" button under one of the app's own form screens.
 *
 * The form is used exactly as it is. "Done" navigates away, so the form's own
 * "save before leaving" step runs first, then the guided screen marks the item
 * finished and shows what's next.
 *
 * The form saves an edit by looking the item up in its section's list. The
 * app's own screens always come from that list, but a guided step opens the
 * form directly. So the list is loaded here first, and the form isn't shown
 * without it: typing into it then would be lost.
 */

import {
  Redirect,
  type Href,
  useLocalSearchParams,
  useRouter,
} from "expo-router";
import React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import { colors, spacing } from "@/constants/theme";
import { isTask } from "@/lib/guidance/catalog";
import { GUIDED_PLANNING } from "@/lib/guidance/flag";
import { GuideButton, textStyles } from "./ui";

/** The section's list, from the app's own list query. */
interface SectionList {
  data: unknown;
  isError: boolean;
  fetchStatus: "fetching" | "paused" | "idle";
  refetch: () => unknown;
}

export function GuidedForm({
  list,
  children,
}: {
  /** Leave out when the form loads its own list, as the wish forms do. */
  list?: SectionList;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isTyping = useKeyboardState((keyboard) => keyboard.isVisible);
  const { guideKey = "", entryId = "" } = useLocalSearchParams<{
    guideKey?: string;
    entryId?: string;
  }>();

  if (!GUIDED_PLANNING || !isTask(guideKey))
    return <Redirect href="/(app)/(tabs)/home" />;

  // `at` makes each Done different, so the same step can be done twice.
  const done = () =>
    router.dismissTo(
      `/guide?go=done&key=${guideKey}&item=${entryId}&at=${Date.now()}` as Href,
    );

  if (list && list.data === undefined) {
    const stuck = list.isError || list.fetchStatus === "paused";
    return (
      <View style={[styles.screen, styles.waiting]}>
        {stuck ? (
          <>
            <Text style={[textStyles.lead, styles.centerText]}>
              We couldn&apos;t open this just now. Check your signal and try
              again.
            </Text>
            <GuideButton title="Try again" onPress={() => void list.refetch()} />
            <GuideButton
              title="Not now"
              look="quiet"
              onPress={() => router.dismissTo("/(app)/(tabs)/home")}
            />
          </>
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {/* The button below covers the bottom safe area, so the form shouldn't */}
      <SafeAreaInsetsContext.Provider value={{ ...insets, bottom: 0 }}>
        <View style={styles.form}>{children}</View>
      </SafeAreaInsetsContext.Provider>
      {/* Out of the way while typing. It's behind the keyboard then, and the
          form's own "hide keyboard" button would sit too high above it. */}
      {!isTyping && (
        <View
          style={[styles.bar, { paddingBottom: insets.bottom + spacing.sm }]}
        >
          <GuideButton title="Done" onPress={done} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  form: { flex: 1 },
  waiting: { justifyContent: "center", padding: spacing.lg },
  centerText: { textAlign: "center" },
  bar: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.background,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
});
