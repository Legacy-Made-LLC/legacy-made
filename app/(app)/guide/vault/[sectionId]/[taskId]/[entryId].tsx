/** The app's own information form, with a "Done" button for guided steps. */

import { GuidedForm } from "@/components/guidance/GuidedForm";
import Form from "@/app/(app)/vault/[sectionId]/[taskId]/[entryId]";

export default function GuidedEntry() {
  return (
    <GuidedForm>
      <Form />
    </GuidedForm>
  );
}
