import {
  requestLinkReceiveStart,
  takeLinkReceiveStart,
} from "./linkReceiveStart";

describe("the request to start receiving on the linking screen", () => {
  it("is not there when nothing in the app asked for it", () => {
    expect(takeLinkReceiveStart()).toBe(false);
  });

  it("is good for one screen open", () => {
    requestLinkReceiveStart();

    expect(takeLinkReceiveStart()).toBe(true);
    expect(takeLinkReceiveStart()).toBe(false);
  });
});
