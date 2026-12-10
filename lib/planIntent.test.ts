import { planDetailsForIntent } from "./planIntent";

describe("planDetailsForIntent", () => {
  it("asks for the user's own plan", () => {
    expect(planDetailsForIntent({ planningFor: "self" })).toEqual({
      planType: "self",
    });
  });

  it("asks for a plan for the person being helped", () => {
    expect(
      planDetailsForIntent({
        planningFor: "other",
        forName: " Linda ",
        forRelationship: "mother",
      }),
    ).toEqual({
      planType: "dependent",
      forName: "Linda",
      forRelationship: "mother",
    });
  });

  it("asks for no plan for an invited person or no answer", () => {
    expect(planDetailsForIntent({ planningFor: "invited" })).toBeNull();
    expect(planDetailsForIntent(null)).toBeNull();
  });
});
