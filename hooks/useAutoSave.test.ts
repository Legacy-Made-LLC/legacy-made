import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  useAutoSave,
  type UseAutoSaveOptions,
  type UseAutoSaveReturn,
} from "./useAutoSave";
import { toast } from "./useToast";

jest.mock("@/lib/logger", () => ({ logger: { info: jest.fn() } }));
jest.mock("./useToast", () => ({ toast: { error: jest.fn() } }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Draft {
  text: string;
}

/** A save the test finishes by hand. */
function heldSave<T>() {
  let succeed!: (value: T) => void;
  let fail!: (error: Error) => void;
  const promise = new Promise<T>((resolve, reject) => {
    succeed = resolve;
    fail = reject;
  });
  return { promise, succeed, fail };
}

const offline = new Error("Network request failed");

/** Runs the real hook, and returns a getter for its latest result. */
async function openForm(options: Partial<UseAutoSaveOptions<Draft>> = {}) {
  const onCreate = jest.fn<Promise<string>, [Draft]>(async () => "new-id");
  const onUpdate = jest.fn<Promise<void>, [string, Draft]>(async () => {});
  let latest!: UseAutoSaveReturn<Draft>;
  function Form() {
    latest = useAutoSave<Draft>({ onCreate, onUpdate, ...options });
    return null;
  }
  let screen!: ReactTestRenderer;
  await act(async () => {
    screen = create(createElement(Form));
  });
  /** Another plan is opened while the form is still there. */
  const openPlan = (planId: string) =>
    act(async () => {
      options = { ...options, planId };
      screen.update(createElement(Form));
    });
  const form = () => {
    // What the screen reacts to has to match, whatever has happened so far
    expect(latest.isUnsaved).toBe(latest.hasUnsavedChanges());
    return latest;
  };
  return { form, onCreate, onUpdate, openPlan };
}

const type = (form: () => UseAutoSaveReturn<Draft>, text: string) =>
  act(async () => form().triggerSave({ text }, true));

const wait = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

/** Leaves the form: what flushSave came back with, or the error it threw. */
async function leave(form: () => UseAutoSaveReturn<Draft>) {
  let outcome: { savedAs?: string; error?: unknown } | undefined;
  await act(async () => {
    form()
      .flushSave()
      .then(
        (savedAs) => (outcome = { savedAs }),
        (error: unknown) => (outcome = { error }),
      );
    await jest.advanceTimersByTimeAsync(200);
  });
  return outcome;
}

describe("useAutoSave", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(toast.error).mockClear();
  });
  afterEach(() => jest.useRealTimers());

  it("says so when the save made on leaving fails", async () => {
    const { form, onUpdate } = await openForm({ initialId: "wish-1" });
    onUpdate.mockRejectedValue(offline);
    await type(form, "Sell the boat");

    expect(await leave(form)).toEqual({ error: offline });
    expect(form().hasUnsavedChanges()).toBe(true);
  });

  it("says so when a save already on its way fails while leaving", async () => {
    const save = heldSave<void>();
    const { form, onUpdate } = await openForm({ initialId: "wish-1" });
    onUpdate.mockReturnValueOnce(save.promise);
    await type(form, "Sell the boat");
    await wait(600);

    const leaving = leave(form);
    save.fail(offline);
    expect(await leaving).toEqual({ error: offline });
  });

  it("tries the text of an earlier failed save again on leaving", async () => {
    const { form, onCreate } = await openForm();
    onCreate.mockRejectedValueOnce(offline);
    await type(form, "Sell the boat");
    await wait(600);
    expect(form().status).toBe("error");
    await act(async () => form().dismissError());
    expect(form().hasUnsavedChanges()).toBe(true);

    expect(await leave(form)).toEqual({ savedAs: "new-id" });
    expect(onCreate).toHaveBeenLastCalledWith({ text: "Sell the boat" });
    expect(form().hasUnsavedChanges()).toBe(false);
  });

  it("still saves what was typed while a save was failing", async () => {
    const save = heldSave<void>();
    const { form, onUpdate } = await openForm({ initialId: "wish-1" });
    onUpdate.mockReturnValueOnce(save.promise);
    await type(form, "Sell");
    await wait(600);
    await type(form, "Sell the boat");
    save.fail(offline);
    await wait(600);

    expect(onUpdate).toHaveBeenLastCalledWith("wish-1", {
      text: "Sell the boat",
    });
    expect(form().hasUnsavedChanges()).toBe(false);
  });

  it("keeps the newest text when a save with more waiting behind it fails", async () => {
    const save = heldSave<void>();
    const { form, onUpdate } = await openForm({ initialId: "wish-1" });
    onUpdate.mockReturnValueOnce(save.promise);
    await type(form, "Sell");
    await wait(600);
    await type(form, "Sell the boat");
    await wait(600); // waits behind the first save
    save.fail(offline);
    await wait(0);

    expect(await leave(form)).toEqual({ savedAs: "wish-1" });
    expect(onUpdate).toHaveBeenLastCalledWith("wish-1", {
      text: "Sell the boat",
    });
  });

  it("never sends older text after a later save worked", async () => {
    const { form, onUpdate } = await openForm({ initialId: "wish-1" });
    onUpdate.mockRejectedValueOnce(offline);
    await type(form, "Sell");
    await wait(600);
    await type(form, "Sell the boat");
    await wait(600);
    expect(await leave(form)).toEqual({ savedAs: "wish-1" });

    expect(onUpdate.mock.calls.map(([, data]) => data.text)).toEqual([
      "Sell",
      "Sell the boat",
    ]);
  });

  it("keeps unsaved text when the item turns out to exist on the server", async () => {
    // The answer to a create got lost, and the item shows up in a refetch.
    const { form, onCreate, onUpdate } = await openForm();
    onCreate.mockRejectedValueOnce(offline);
    await type(form, "Sell the boat");
    await wait(600);
    await act(async () => form().reset("wish-1"));

    expect(await leave(form)).toEqual({ savedAs: "wish-1" });
    expect(onUpdate).toHaveBeenCalledWith("wish-1", { text: "Sell the boat" });
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it("drops unsaved text when moving to a different item", async () => {
    const { form, onUpdate } = await openForm({ initialId: "wish-1" });
    onUpdate.mockRejectedValueOnce(offline);
    await type(form, "Sell the boat");
    await wait(600);
    await act(async () => form().reset("wish-2"));

    expect(await leave(form)).toEqual({ savedAs: "wish-2" });
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it("never retries a failed save in another plan", async () => {
    const { form, onCreate, openPlan } = await openForm({ planId: "mine" });
    onCreate.mockRejectedValueOnce(offline);
    await type(form, "Sell the boat");
    await wait(600);
    await openPlan("shared");

    expect(await leave(form)).toEqual({ savedAs: undefined });
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it("drops a save that fails after another plan was opened", async () => {
    const save = heldSave<string>();
    const { form, onCreate, openPlan } = await openForm({ planId: "mine" });
    onCreate.mockReturnValueOnce(save.promise);
    await type(form, "Sell the boat");
    await wait(600);
    await openPlan("shared");

    const leaving = leave(form);
    save.fail(offline);
    expect(await leaving).toEqual({ savedAs: undefined });
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it("has nothing left to save once its item is deleted", async () => {
    const { form, onUpdate } = await openForm({ initialId: "wish-1" });
    onUpdate.mockRejectedValueOnce(offline);
    await type(form, "Sell the boat");
    await wait(600);
    await act(async () => form().reset("wish-1"));

    expect(await leave(form)).toEqual({ savedAs: "wish-1" });
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it("leaves without saving again when everything is saved", async () => {
    const { form, onUpdate } = await openForm({ initialId: "wish-1" });
    await type(form, "Sell the boat");
    expect(form().hasUnsavedChanges()).toBe(true);
    await wait(600);
    expect(form().hasUnsavedChanges()).toBe(false);

    expect(await leave(form)).toEqual({ savedAs: "wish-1" });
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });
});
