import {
  MIN_CHECK_INTERVAL_MS,
  RELOAD_AFTER_BACKGROUND_MS,
  resumeAction,
} from "./resumeAction";

describe("resumeAction", () => {
  const minute = 60 * 1000;

  it("reloads into a pending update after a long background", () => {
    expect(resumeAction(RELOAD_AFTER_BACKGROUND_MS, 0, true)).toBe("reload");
  });

  it("never reloads after a short background, even with an update waiting", () => {
    expect(resumeAction(RELOAD_AFTER_BACKGROUND_MS - 1, Infinity, true)).toBe(
      "check",
    );
    expect(resumeAction(5 * minute, 0, true)).toBe("none");
  });

  it("checks when nothing is pending and the last check is old", () => {
    expect(resumeAction(2 * 60 * minute, Infinity, false)).toBe("check");
    expect(resumeAction(minute, MIN_CHECK_INTERVAL_MS, false)).toBe("check");
  });

  it("does nothing when it checked recently", () => {
    expect(resumeAction(minute, MIN_CHECK_INTERVAL_MS - 1, false)).toBe("none");
  });
});
