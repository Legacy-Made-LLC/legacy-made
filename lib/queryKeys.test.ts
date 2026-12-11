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

  it("keeps a retry with the plan the save started for", async () => {
    const savedTo: string[] = [];
    const optionsFor = (planId: string) => ({
      ...saveOptions(
        planId,
        savedTo,
        mutationKeys.planContent(planId, "wishes.update"),
      ),
      retry: 1,
      retryDelay: 0,
    });
    const observer = new MutationObserver(new QueryClient(), {
      ...optionsFor("plan-a"),
      mutationFn: async (_text: string) => {
        // The first try fails, and the other plan is opened before the retry
        if (savedTo.push("plan-a") === 1) {
          observer.setOptions(optionsFor("plan-b"));
          throw new Error("offline");
        }
      },
    });

    await observer.mutate("typed in plan A");

    expect(savedTo).toEqual(["plan-a", "plan-a"]);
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
