import {
  MIN_CHECK_INTERVAL_MS,
  RELOAD_AFTER_BACKGROUND_MS,
  RELOAD_SAFE_PATHS,
  resumeAction,
  type ResumeState,
} from "./resumeAction";

describe("resumeAction", () => {
  const minute = 60 * 1000;
  const base: ResumeState = {
    backgroundedForMs: RELOAD_AFTER_BACKGROUND_MS,
    msSinceLastCheck: 0,
    updatePending: true,
    safeToReload: true,
  };

  it("reloads into a pending update after a long background", () => {
    expect(resumeAction(base)).toBe("reload");
  });

  it("never reloads after a short background", () => {
    expect(
      resumeAction({
        ...base,
        backgroundedForMs: RELOAD_AFTER_BACKGROUND_MS - 1,
      }),
    ).toBe("none");
  });

  it("waits when a reload would lose work", () => {
    expect(resumeAction({ ...base, safeToReload: false })).toBe("none");
    expect(
      resumeAction({
        ...base,
        safeToReload: false,
        msSinceLastCheck: Infinity,
      }),
    ).toBe("none");
  });

  it("checks when nothing is pending and the last check is old", () => {
    const idle = { ...base, updatePending: false };
    expect(
      resumeAction({
        ...idle,
        backgroundedForMs: 120 * minute,
        msSinceLastCheck: Infinity,
      }),
    ).toBe("check");
    expect(
      resumeAction({
        ...idle,
        backgroundedForMs: minute,
        msSinceLastCheck: MIN_CHECK_INTERVAL_MS,
      }),
    ).toBe("check");
  });

  it("does nothing when it checked recently", () => {
    expect(
      resumeAction({
        ...base,
        updatePending: false,
        backgroundedForMs: minute,
        msSinceLastCheck: MIN_CHECK_INTERVAL_MS - 1,
      }),
    ).toBe("none");
  });

  it("treats only the top-level tabs as safe", () => {
    expect(RELOAD_SAFE_PATHS.has("/home")).toBe(true);
    expect(RELOAD_SAFE_PATHS.has("/plans")).toBe(true);
    expect(RELOAD_SAFE_PATHS.has("/plans/new")).toBe(false);
    expect(RELOAD_SAFE_PATHS.has("/family/contacts/new")).toBe(false);
    expect(RELOAD_SAFE_PATHS.has("/paywall")).toBe(false);
  });
});
