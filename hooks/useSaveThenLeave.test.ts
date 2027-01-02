import { createElement } from "react";
import { Alert } from "react-native";
import { act, create } from "react-test-renderer";

import { useSaveThenLeave } from "./useSaveThenLeave";

jest.mock("react-native", () => ({ Alert: { alert: jest.fn() } }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const alert = jest.mocked(Alert.alert);
const limitReached = new Error(
  "You've reached your limit of 5 wishes. Upgrade your plan to add more.",
);

/** Tries to leave a form once per tap; returns the spy that closes it. */
async function tapBack(
  flushSave: () => Promise<string | undefined>,
  { recordId, taps = 1 }: { recordId?: string; taps?: number } = {},
) {
  let saveThenLeave!: ReturnType<typeof useSaveThenLeave>;
  function Form() {
    saveThenLeave = useSaveThenLeave({ flushSave, recordId });
    return null;
  }
  await act(async () => {
    create(createElement(Form));
  });
  const leave = jest.fn();
  await act(async () => {
    await Promise.all(Array.from({ length: taps }, () => saveThenLeave(leave)));
  });
  return leave;
}

describe("useSaveThenLeave", () => {
  beforeEach(() => alert.mockReset());

  it("closes the form once everything is saved", async () => {
    const leave = await tapBack(async () => "wish-1");
    expect(leave).toHaveBeenCalledTimes(1);
    expect(alert).not.toHaveBeenCalled();
  });

  it("keeps the form open and asks when the save fails", async () => {
    const leave = await tapBack(async () => {
      throw new Error("Network request failed");
    });
    expect(leave).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledTimes(1);

    const [title, , buttons = []] = alert.mock.calls[0];
    expect(title).toBe("Could Not Save");
    buttons.find((b) => b.text === "Stay")?.onPress?.();
    expect(leave).not.toHaveBeenCalled();
    buttons.find((b) => b.text === "Discard")?.onPress?.();
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it("asks once when Back is tapped again during a slow save", async () => {
    await tapBack(
      async () => {
        throw new Error("Network request failed");
      },
      { taps: 3 },
    );
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it("leaves a new item over the limit to the page's upgrade prompt", async () => {
    const leave = await tapBack(async () => {
      throw limitReached;
    });
    expect(leave).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
  });

  it("always offers a way out of an item that's already saved", async () => {
    await tapBack(
      async () => {
        throw limitReached;
      },
      { recordId: "wish-1" },
    );
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it("asks when storage is full, which doesn't block the draft", async () => {
    await tapBack(async () => {
      throw new Error("Storage limit exceeded");
    });
    expect(alert).toHaveBeenCalledTimes(1);
  });
});
