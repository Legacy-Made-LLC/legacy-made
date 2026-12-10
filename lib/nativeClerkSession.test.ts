import {
  clearEndedNativeSession,
  type NativeClerkSessionApi,
} from "./nativeClerkSession";

const ENDED_SESSION = "sess_ended_from_outside";

/** A native module that holds the given session until it is signed out. */
function nativeClerkHolding(
  session: Awaited<ReturnType<NativeClerkSessionApi["getSession"]>>,
) {
  let held = session;
  return {
    getSession: jest.fn(() => Promise.resolve(held)),
    signOut: jest.fn(() => {
      held = null;
      return Promise.resolve();
    }),
  };
}

describe("clearEndedNativeSession", () => {
  it("signs the native SDK out of the session the app just lost", async () => {
    const nativeClerk = nativeClerkHolding({
      session: { id: ENDED_SESSION },
    });

    await expect(
      clearEndedNativeSession(nativeClerk, ENDED_SESSION),
    ).resolves.toBe("cleared");

    expect(nativeClerk.signOut).toHaveBeenCalledTimes(1);
    await expect(nativeClerk.getSession()).resolves.toBeNull();
  });

  it("reads the session id from either field the native module uses", async () => {
    const nativeClerk = nativeClerkHolding({ sessionId: ENDED_SESSION });

    await expect(
      clearEndedNativeSession(nativeClerk, ENDED_SESSION),
    ).resolves.toBe("cleared");
  });

  it("leaves a different session alone, since it may be a live one", async () => {
    const nativeClerk = nativeClerkHolding({
      session: { id: "sess_signed_in_since" },
    });

    await expect(
      clearEndedNativeSession(nativeClerk, ENDED_SESSION),
    ).resolves.toBe("nothing_to_clear");

    expect(nativeClerk.signOut).not.toHaveBeenCalled();
  });

  it.each([
    ["no session", null],
    ["an empty answer", {}],
    ["a session without an id", { session: {} }],
  ])("does nothing when the native SDK holds %s", async (_name, session) => {
    const nativeClerk = nativeClerkHolding(session);

    await expect(
      clearEndedNativeSession(nativeClerk, ENDED_SESSION),
    ).resolves.toBe("nothing_to_clear");

    expect(nativeClerk.signOut).not.toHaveBeenCalled();
  });

  it("does nothing in a build without the native module", async () => {
    await expect(clearEndedNativeSession(null, ENDED_SESSION)).resolves.toBe(
      "unavailable",
    );
  });

  it("treats a native SDK that isn't configured yet as holding nothing", async () => {
    const nativeClerk = {
      getSession: jest.fn(() =>
        Promise.reject(
          Object.assign(new Error("Clerk SDK is not initialized."), {
            code: "E_NOT_INITIALIZED",
          }),
        ),
      ),
      signOut: jest.fn(),
    };

    await expect(
      clearEndedNativeSession(nativeClerk, ENDED_SESSION),
    ).resolves.toBe("not_ready");

    expect(nativeClerk.signOut).not.toHaveBeenCalled();
  });

  it("passes on any other failure to read the native session", async () => {
    const nativeClerk = {
      getSession: jest.fn(() => Promise.reject(new Error("bridge is gone"))),
      signOut: jest.fn(),
    };

    await expect(
      clearEndedNativeSession(nativeClerk, ENDED_SESSION),
    ).rejects.toThrow("bridge is gone");
  });

  it("passes on a failed native sign-out, so the caller can log it", async () => {
    const nativeClerk = {
      getSession: jest.fn(() =>
        Promise.resolve({ session: { id: ENDED_SESSION } }),
      ),
      signOut: jest.fn(() => Promise.reject(new Error("Sign out failed"))),
    };

    await expect(
      clearEndedNativeSession(nativeClerk, ENDED_SESSION),
    ).rejects.toThrow("Sign out failed");
  });
});
