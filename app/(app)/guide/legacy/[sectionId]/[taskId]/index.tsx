/** The app's own story form, with a "Done" button for guided steps. */

import { GuidedForm } from "@/components/guidance/GuidedForm";
import Form from "@/app/(app)/legacy/[sectionId]/[taskId]/index";

export default function GuidedStory() {
  return (
    <GuidedForm>
      <Form />
    </GuidedForm>
  );
}
