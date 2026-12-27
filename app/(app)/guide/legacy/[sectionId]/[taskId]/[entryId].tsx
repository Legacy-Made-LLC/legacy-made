/** The app's own message form, with a "Done" button for guided steps. */

import { GuidedForm } from "@/components/guidance/GuidedForm";
import Form from "@/app/(app)/legacy/[sectionId]/[taskId]/[entryId]";

export default function GuidedMessage() {
  return (
    <GuidedForm>
      <Form />
    </GuidedForm>
  );
}
