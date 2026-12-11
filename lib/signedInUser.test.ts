import { signedInUserChange } from "./signedInUser";

describe("signedInUserChange", () => {
  it("is 'none' on the first reading, whoever is signed in", () => {
    expect(signedInUserChange(undefined, null)).toBe("none");
    expect(signedInUserChange(undefined, "user-sam")).toBe("none");
  });

  it("is 'none' when someone signs in", () => {
    expect(signedInUserChange(null, "user-sam")).toBe("none");
  });

  it("is 'none' while the same user stays signed in, or nobody is", () => {
    expect(signedInUserChange("user-sam", "user-sam")).toBe("none");
    expect(signedInUserChange(null, null)).toBe("none");
  });

  it("is 'signed_out' when the session ends", () => {
    expect(signedInUserChange("user-sam", null)).toBe("signed_out");
  });

  it("is 'switched' when another user takes the place of the first", () => {
    expect(signedInUserChange("user-sam", "user-pat")).toBe("switched");
  });
});
