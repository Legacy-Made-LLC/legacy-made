/**
 * QualityOfLifeForm - Form for "Quality of Life" wish
 *
 * Uses ReflectionChoices for condition selection where user
 * would not want aggressive treatment.
 * Task: wishes.carePrefs.qualityOfLife
 *
 * Auto-save enabled - changes are saved automatically after 600ms of inactivity.
 */

import type { QualityOfLifeMetadata } from "@/api/types";
import { ExpandableGuidanceCard } from "@/components/ui/ExpandableGuidanceCard";
import { TextArea } from "@/components/ui/TextArea";
import { colors, spacing } from "@/constants/theme";
import { usePerspectiveText } from "@/contexts/LocaleContext";
import { qualityOfLifeConditions } from "@/constants/wishes";
import { Ionicons } from "@expo/vector-icons";
import { useForm } from "@tanstack/react-form";
import { useNavigation } from "expo-router";
import React, { useCallback, useEffect, useMemo } from "react";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { WishFormProps, WishSaveData } from "../registry";
import { generateQualityOfLifeSchema } from "../schemaGenerators";
import {
  ReflectionChoices,
  ReflectionPrompt,
  withCardText,
  type CardTextOverrides,
} from "../shared/ReflectionChoices";
import { wishesFormStyles } from "./formStyles";

/**
 * Card wording for people other than the plan's subject. Two condition
 * cards are written in the first person (constants/wishes-structure.ts);
 * these replace them. Keyed by card id.
 */
const familyCards: CardTextOverrides = {
  noCommunicate: {
    description: "When they can't express what they're feeling or thinking",
  },
  fullCare: {
    description: "When they can no longer feed, bathe, or care for themselves",
  },
};

const caregiverCards: CardTextOverrides = {
  noCommunicate: {
    description: "When {name} can't express what they're feeling or thinking",
  },
  fullCare: {
    description:
      "When {name} can no longer feed, bathe, or care for themselves",
  },
};

const NO_CARD_OVERRIDES: CardTextOverrides = {};

const formText = {
  owner: {
    question: "I would not want aggressive treatment if I were...",
    context:
      "Select any that feel true for you. Leave blank if you're not sure.",
    cards: NO_CARD_OVERRIDES,
    selectedCard: "This matters to me",
    unselectedCard: "Tap if this resonates",
  },
  family: {
    question: "They would not want aggressive treatment if they were...",
    context: "These are the conditions they selected. Left blank if unsure.",
    cards: familyCards,
    selectedCard: "This matters to them",
    unselectedCard: "Tap if this resonates",
  },
  caregiver: {
    question: "{name} would not want aggressive treatment if they were...",
    context:
      "Select any that feel true for {name}. If you're not sure, leave this blank and ask them.",
    cards: caregiverCards,
    // The cards here are conditions, so "this matters to {name}" would
    // read wrong.
    selectedCard: "{name} would not want aggressive treatment here",
    unselectedCard: "Tap if this applies",
  },
};

interface QualityOfLifeFormValues {
  selectedConditions: string[];
  notes: string;
}

export function QualityOfLifeForm({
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
    () => withCardText(qualityOfLifeConditions, t.cards),
    [t.cards],
  );

  const initialMetadata = initialData?.metadata as
    QualityOfLifeMetadata | undefined;

  const defaultValues = useMemo<QualityOfLifeFormValues>(
    () => ({
      selectedConditions: initialMetadata?.conditions ?? [],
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
      const metadata: QualityOfLifeMetadata = {
        conditions: values.selectedConditions,
      };

      return {
        title: "Quality of Life",
        notes: values.notes.trim() || null,
        metadata: metadata as unknown as Record<string, unknown>,
        metadataSchema: generateQualityOfLifeSchema(),
      };
    };

    registerGetSaveData?.(getSaveData);
  }, [form, registerGetSaveData]);

  useEffect(() => {
    navigation.setOptions({
      title: "Quality of Life",
    });
  }, [navigation]);

  const handleToggle = useCallback(
    (id: string) => {
      const currentValues = form.getFieldValue("selectedConditions");
      const newValues = currentValues.includes(id)
        ? currentValues.filter((v) => v !== id)
        : [...currentValues, id];
      form.setFieldValue("selectedConditions", newValues);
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

      <form.Field name="selectedConditions">
        {(field) => (
          <ReflectionChoices
            choices={choices}
            selectedText={t.selectedCard}
            unselectedText={t.unselectedCard}
            selected={field.state.value}
            onToggle={handleToggle}
            disabled={readOnly}
          />
        )}
      </form.Field>

      <form.Field name="notes">
        {(field) => (
          <TextArea
            label="Anything to add or clarify?"
            value={field.state.value}
            onChangeText={(text) => field.handleChange(text)}
            placeholder="Any nuances, exceptions, or additional context..."
            maxLength={2000}
            containerStyle={wishesFormStyles.notesSection}
            disabled={readOnly}
          />
        )}
      </form.Field>
    </KeyboardAwareScrollView>
  );
}
