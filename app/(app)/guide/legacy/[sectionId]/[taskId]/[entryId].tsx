/** The app's own message form, with a "Done" button for guided steps. */

import { useLocalSearchParams } from "expo-router";

import { GuidedForm } from "@/components/guidance/GuidedForm";
import Form from "@/app/(app)/legacy/[sectionId]/[taskId]/[entryId]";
import { useMessagesQuery } from "@/hooks/queries";
import { isTask } from "@/lib/guidance/catalog";

export default function GuidedMessage() {
  const { guideKey = "" } = useLocalSearchParams<{ guideKey?: string }>();
  const list = useMessagesQuery(isTask(guideKey) ? guideKey : undefined);
  return (
    <GuidedForm list={list}>
      <Form />
    </GuidedForm>
  );
}
