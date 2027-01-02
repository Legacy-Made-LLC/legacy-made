import { createElement } from "react";
import { Alert } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { useAutoSave, type UseAutoSaveReturn } from "./useAutoSave";
import { useExistingItem } from "./useExistingItem";

jest.mock("react-native", () => ({ Alert: { alert: jest.fn() } }));
jest.mock("@/lib/logger", () => ({ logger: { info: jest.fn() } }));
jest.mock("./useToast", () => ({ toast: { error: jest.fn() } }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const alert = jest.mocked(Alert.alert);
const offline = new Error("Network request failed");
interface Wish {
  id: string;
  text: string;
}

/** A form with one item, whose first save fails. */
async function openForm() {
  const stored = new Map<string, string>();
  const onKeepTheirs = jest.fn();
  let online = false;
  let item: Wish | undefined;
  let form!: UseAutoSaveReturn<string>;
  function Form() {
    form = useAutoSave<string>({
      onCreate: async (text) => {
        if (!online) throw offline;
        stored.set("made-here", text);
        return "made-here";
      },
      onUpdate: async (id, text) => {
        if (!online) throw offline;
        stored.set(id, text);
      },
    });
    useExistingItem({
      autoSave: form,
      item,
      isOwnUnanswered: (wish) => wish.text === "mine",
      onKeepTheirs,
    });
    return null;
  }
  let screen!: ReactTestRenderer;
  await act(async () => {
    screen = create(createElement(Form));
  });
  const wait = (ms: number) =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });
  return {
    stored,
    onKeepTheirs,
    form: () => form,
    type: async (text: string) => {
      await act(async () => form.triggerSave(text, true));
      await wait(600);
    },
    goOnline: () => (online = true),
    /** The list is read again, and this is on the server. */
    appears: (wish: Wish) =>
      act(async () => {
        item = wish;
        stored.set(wish.id, wish.text);
        screen.update(createElement(Form));
      }),
    choose: async (label: string) => {
      const button = alert.mock.lastCall?.[2]?.find((b) => b.text === label);
      await act(async () => button?.onPress?.());
      await wait(100);
    },
    leave: async () => {
      let error: unknown;
      await act(async () => {
        form.flushSave().catch((err: unknown) => (error = err));
        await jest.advanceTimersByTimeAsync(1000);
      });
      return error;
    },
  };
}

describe("useExistingItem", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    alert.mockReset();
  });
  afterEach(() => jest.useRealTimers());

  it("just uses the item when nothing was typed", async () => {
    const page = await openForm();
    await page.appears({ id: "w1", text: "theirs" });
    expect(page.form().recordId).toBe("w1");
    expect(alert).not.toHaveBeenCalled();
  });

  it("carries on with its own item when only the answer was lost", async () => {
    const page = await openForm();
    await page.type("mine");
    await page.appears({ id: "w1", text: "mine" });
    page.goOnline();
    await page.type("mine and more");
    expect([...page.stored]).toEqual([["w1", "mine and more"]]);
    expect(alert).not.toHaveBeenCalled();
  });

  it("never writes over someone else's words without asking", async () => {
    const page = await openForm();
    await page.type("mine, longer");
    await page.appears({ id: "w9", text: "theirs" });
    page.goOnline();
    expect(alert).toHaveBeenCalledTimes(1);

    await page.type("mine, even longer");
    expect(await page.leave()).toBeInstanceOf(Error);
    expect([...page.stored]).toEqual([["w9", "theirs"]]);
    expect(page.form().hasUnsavedChanges()).toBe(true);
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it("keeps theirs when asked to, and the form can save again", async () => {
    const page = await openForm();
    await page.type("mine, longer");
    await page.appears({ id: "w9", text: "theirs" });
    page.goOnline();
    await page.choose("Keep theirs");
    expect(page.onKeepTheirs).toHaveBeenCalledTimes(1);
    expect(page.form().hasUnsavedChanges()).toBe(false);

    await page.type("theirs, edited");
    expect([...page.stored]).toEqual([["w9", "theirs, edited"]]);
  });

  it("replaces theirs with the newest text when asked to", async () => {
    const page = await openForm();
    await page.type("mine, longer");
    await page.appears({ id: "w9", text: "theirs" });
    page.goOnline();
    await page.choose("Replace it with mine");
    expect([...page.stored]).toEqual([["w9", "mine, longer"]]);
    expect(page.onKeepTheirs).not.toHaveBeenCalled();
    expect(await page.leave()).toBeUndefined();
  });
});
