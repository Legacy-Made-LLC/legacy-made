import { MutationObserver, QueryClient } from "@tanstack/react-query";

import { mutationKeys } from "./queryKeys";

/**
 * What a content mutation hook gives TanStack Query on each render: the save
 * closes over the plan on screen at that render.
 */
function saveOptions(
  planId: string,
  savedTo: string[],
  mutationKey?: readonly unknown[],
) {
  return {
    mutationKey,
    // The hooks cancel queries here, so the save itself starts a tick later
    onMutate: async () => {},
    mutationFn: async (_text: string) => {
      savedTo.push(planId);
    },
  };
}

describe("mutationKeys.planContent", () => {
  it("keeps a save that is in flight with the plan it started for", async () => {
    const savedTo: string[] = [];
    const optionsFor = (planId: string) =>
      saveOptions(
        planId,
        savedTo,
        mutationKeys.planContent(planId, "wishes.create"),
      );
    const observer = new MutationObserver(
      new QueryClient(),
      optionsFor("plan-a"),
    );

    const save = observer.mutate("typed in plan A");
    // useMutation does this when the hook renders again for another plan
    observer.setOptions(optionsFor("plan-b"));
    await save;

    expect(savedTo).toEqual(["plan-a"]);
  });

  it("is needed: without a key the save in flight moves to the new plan", async () => {
    const savedTo: string[] = [];
    const observer = new MutationObserver(
      new QueryClient(),
      saveOptions("plan-a", savedTo),
    );

    const save = observer.mutate("typed in plan A");
    observer.setOptions(saveOptions("plan-b", savedTo));
    await save;

    expect(savedTo).toEqual(["plan-b"]);
  });
});
