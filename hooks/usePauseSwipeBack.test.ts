import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { usePauseSwipeBack } from "./usePauseSwipeBack";

const mockNavigation = { setOptions: jest.fn() };
jest.mock("expo-router", () => ({ useNavigation: () => mockNavigation }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function Form({ unsaved }: { unsaved: boolean }) {
  usePauseSwipeBack(unsaved);
  return null;
}

it("turns swiping back off only while something is unsaved", async () => {
  let screen!: ReactTestRenderer;
  const canSwipe = () =>
    mockNavigation.setOptions.mock.lastCall[0].gestureEnabled;
  const show = (unsaved: boolean) =>
    act(async () => screen.update(createElement(Form, { unsaved })));

  await act(async () => {
    screen = create(createElement(Form, { unsaved: false }));
  });
  expect(canSwipe()).toBe(true);
  await show(true);
  expect(canSwipe()).toBe(false);
  await show(false);
  expect(canSwipe()).toBe(true);
});
