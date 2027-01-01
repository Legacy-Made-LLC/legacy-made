/** The app's own information form, with a "Done" button for guided steps. */

import { useLocalSearchParams } from "expo-router";

import { GuidedForm } from "@/components/guidance/GuidedForm";
import Form from "@/app/(app)/vault/[sectionId]/[taskId]/[entryId]";
import { useEntriesQuery } from "@/hooks/queries";
import { isTask } from "@/lib/guidance/catalog";

export default function GuidedEntry() {
  const { guideKey = "" } = useLocalSearchParams<{ guideKey?: string }>();
  const list = useEntriesQuery(isTask(guideKey) ? guideKey : undefined);
  return (
    <GuidedForm list={list}>
      <Form />
    </GuidedForm>
  );
}
