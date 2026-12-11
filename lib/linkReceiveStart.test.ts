import {
  LINK_RECEIVE_START_WINDOW_MS,
  requestLinkReceiveStart,
  takeLinkReceiveStart,
} from "./linkReceiveStart";

const NOON = Date.UTC(2026, 0, 15, 12);

describe("the request to start receiving on the linking screen", () => {
  it("is not there when nothing in the app asked for it", () => {
    expect(takeLinkReceiveStart(NOON)).toBe(false);
  });

  it("is good for one screen open", () => {
    requestLinkReceiveStart(NOON);

    expect(takeLinkReceiveStart(NOON + 300)).toBe(true);
    expect(takeLinkReceiveStart(NOON + 400)).toBe(false);
  });

  it("is still good at the end of its window", () => {
    requestLinkReceiveStart(NOON);

    expect(takeLinkReceiveStart(NOON + LINK_RECEIVE_START_WINDOW_MS)).toBe(
      true,
    );
  });

  it("is no good once its window has passed, and is used up by the look", () => {
    requestLinkReceiveStart(NOON);

    expect(takeLinkReceiveStart(NOON + LINK_RECEIVE_START_WINDOW_MS + 1)).toBe(
      false,
    );
    expect(takeLinkReceiveStart(NOON + 300)).toBe(false);
  });

  it("is no good when the clock went backward since it was made", () => {
    requestLinkReceiveStart(NOON);

    expect(takeLinkReceiveStart(NOON - 1)).toBe(false);
  });
});
