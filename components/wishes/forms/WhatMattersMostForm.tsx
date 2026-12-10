/**
 * WhatMattersMostForm - Form for "What Matters Most" wish
 *
 * Uses ReflectionChoices for values selection + free text for additional thoughts.
 * Task: wishes.carePrefs.whatMatters
 *
 * Auto-save enabled - changes are saved automatically after 600ms of inactivity.
 */

import type { WhatMattersMostMetadata } from "@/api/types";
import { ExpandableGuidanceCard } from "@/components/ui/ExpandableGuidanceCard";
import { TextArea } from "@/components/ui/TextArea";
import { colors, spacing } from "@/constants/theme";
import { usePerspectiveText } from "@/contexts/LocaleContext";
import { whatMattersMostValues } from "@/constants/wishes";
import { Ionicons } from "@expo/vector-icons";
import { useForm } from "@tanstack/react-form";
import { useNavigation } from "expo-router";
import React, { useCallback, useEffect, useMemo } from "react";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { WishFormProps, WishSaveData } from "../registry";
import { generateWhatMattersMostSchema } from "../schemaGenerators";
import {
  ReflectionChoices,
  ReflectionPrompt,
  withCardText,
  type CardTextOverrides,
} from "../shared/ReflectionChoices";
import { wishesFormStyles } from "./formStyles";

/**
 * Card wording for people other than the plan's subject. The cards are
 * written in the first person (constants/wishes-structure.ts); these replace
 * the parts that say "I" or "my". Keyed by card id.
 */
const familyCards: CardTextOverrides = {
  comfort: { description: "Physical comfort is a top priority for them" },
  alert: {
    description: "They want to be present, even if it means some discomfort",
  },
  independent: {
    description: "If they can't care for themselves, that changes things",
  },
  connected: { label: "Being with people they love" },
  dignity: {
    label: "Maintaining their dignity",
    description: "How they're seen and treated matters deeply to them",
  },
  fighting: {
    description: "They want every possible treatment, no matter what",
  },
  peaceful: { description: "When it's time, they want to go gently" },
  noburden: {
    description: "They don't want their care to overwhelm their family",
  },
};

const caregiverCards: CardTextOverrides = {
  comfort: { description: "Physical comfort is a top priority for {name}" },
  alert: {
    description: "{name} wants to be present, even if it means some discomfort",
  },
  independent: {
    description: "If {name} can't care for themselves, that changes things",
  },
  connected: { label: "Being with people they love" },
  dignity: {
    label: "Maintaining their dignity",
    description: "How {name} is seen and treated matters deeply to them",
  },
  fighting: {
    description: "{name} wants every possible treatment, no matter what",
  },
  peaceful: { description: "When it's time, {name} wants to go gently" },
  noburden: {
    description: "{name} doesn't want their care to overwhelm the family",
  },
};

const NO_CARD_OVERRIDES: CardTextOverrides = {};

const formText = {
  owner: {
    question: "Select anything that resonates with you:",
    context: "You can choose as many or as few as feel right.",
    notesLabel: "Anything else you'd want those closest to you to understand?",
    notesPlaceholder:
      "In your own words, what does a meaningful life look like to you?",
    cards: NO_CARD_OVERRIDES,
  },
  family: {
    question: "Values that resonate with them:",
    context: "They could choose as many or as few as felt right.",
    notesLabel:
      "Anything else they wanted those closest to them to understand?",
    notesPlaceholder:
      "In their own words, what a meaningful life looks like to them.",
    cards: familyCards,
  },
  caregiver: {
    question: "Select anything that matters to {name}:",
    context: "Choose as many or as few as fit. If you're not sure, ask {name}.",
    notesLabel:
      "Anything else {name} would want those closest to them to understand?",
    notesPlaceholder:
      "In {name's} own words, what does a meaningful life look like?",
    cards: caregiverCards,
  },
};

interface WhatMattersMostFormValues {
  selectedValues: string[];
  notes: string;
}

export function WhatMattersMostForm({
  wishId,
  initialData,
  onFormReady,
  registerGetSaveData,
  guidance,
  readOnly,
}: WishFormProps) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const t = usePerspectiveText(formText);
  const choices = useMemo(
    () => withCardText(whatMattersMostValues, t.cards),
    [t.cards],
  );

  // Extract initial values from initialData
  const initialMetadata = initialData?.metadata as
    WhatMattersMostMetadata | undefined;

  const defaultValues = useMemo<WhatMattersMostFormValues>(
    () => ({
      selectedValues: initialMetadata?.values ?? [],
      notes: initialData?.notes ?? "",
    }),
    [initialMetadata, initialData?.notes],
  );

  const form = useForm({
    defaultValues,
  });

  // Register form with parent for auto-save
  useEffect(() => {
    onFormReady?.(form);
  }, [form, onFormReady]);

  // Register getSaveData function with parent
  useEffect(() => {
    const getSaveData = (): WishSaveData => {
      const values = form.state.values;
      const metadata: WhatMattersMostMetadata = {
        values: values.selectedValues,
      };

      return {
        title: "What Matters Most",
        notes: values.notes.trim() || null,
        metadata: metadata as unknown as Record<string, unknown>,
        metadataSchema: generateWhatMattersMostSchema(),
      };
    };

    registerGetSaveData?.(getSaveData);
  }, [form, registerGetSaveData]);

  useEffect(() => {
    navigation.setOptions({
      title: "What Matters Most",
    });
  }, [navigation]);

  const handleToggle = useCallback(
    (id: string) => {
      const currentValues = form.getFieldValue("selectedValues");
      const newValues = currentValues.includes(id)
        ? currentValues.filter((v) => v !== id)
        : [...currentValues, id];
      form.setFieldValue("selectedValues", newValues);
    },
    [form],
  );

  return (
    <KeyboardAwareScrollView
      style={wishesFormStyles.container}
      contentContainerStyle={[
        wishesFormStyles.content,
        { paddingBottom: insets.bottom + spacing.lg },
      ]}
      bottomOffset={50}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {guidance && (
        <ExpandableGuidanceCard
          icon={guidance.icon as keyof typeof Ionicons.glyphMap}
          triggerText={guidance.triggerText}
          heading={guidance.heading}
          detail={guidance.detail}
          tips={guidance.tips}
          pacingNote={guidance.pacingNote}
          accentColor={colors.featureWishes}
          accentTint={colors.featureWishesTint}
          accentDark={colors.featureWishesDark}
        />
      )}

      <ReflectionPrompt question={t.question} context={t.context} />

      <form.Field name="selectedValues">
        {(field) => (
          <ReflectionChoices
            choices={choices}
            selected={field.state.value}
            onToggle={handleToggle}
            disabled={readOnly}
          />
        )}
      </form.Field>

      <form.Field name="notes">
        {(field) => (
          <TextArea
            label={t.notesLabel}
            value={field.state.value}
            onChangeText={(text) => field.handleChange(text)}
            placeholder={t.notesPlaceholder}
            maxLength={2000}
            containerStyle={wishesFormStyles.notesSection}
            disabled={readOnly}
          />
        )}
      </form.Field>
    </KeyboardAwareScrollView>
  );
}
