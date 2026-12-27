/**
 * Puts a "Done" button under one of the app's own form screens.
 *
 * The form is used exactly as it is. "Done" navigates away, so the form's own
 * "save before leaving" step runs first, then the guided screen marks the item
 * finished and shows what's next.
 */

import { Redirect, type Href, useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { StyleSheet, View } from "react-native";
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import { colors, spacing } from "@/constants/theme";
import { isTask } from "@/lib/guidance/catalog";
import { GUIDED_PLANNING } from "@/lib/guidance/flag";
import { GuideButton } from "./ui";

export function GuidedForm({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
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

  return (
    <View style={styles.screen}>
      {/* The button below covers the bottom safe area, so the form shouldn't */}
      <SafeAreaInsetsContext.Provider value={{ ...insets, bottom: 0 }}>
        <View style={styles.form}>{children}</View>
      </SafeAreaInsetsContext.Provider>
      <View
        style={[styles.bar, { paddingBottom: insets.bottom + spacing.sm }]}
      >
        <GuideButton title="Done" onPress={done} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  form: { flex: 1 },
  bar: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.background,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
});
