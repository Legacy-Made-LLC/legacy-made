/** The app's own wish form, with a "Done" button for guided steps. */

import { GuidedForm } from "@/components/guidance/GuidedForm";
import Form from "@/app/(app)/wishes/[sectionId]/[taskId]/index";

export default function GuidedWish() {
  return (
    <GuidedForm>
      <Form />
    </GuidedForm>
  );
}
