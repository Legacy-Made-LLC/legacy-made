import { getTranslations } from "./index";
import { fillSubjectName, fillSubjectNameInText } from "./subjectName";

describe("fillSubjectNameInText", () => {
  it("fills the name and the possessive", () => {
    expect(
      fillSubjectNameInText("Ask {name} about {name's} accounts.", "Mom"),
    ).toBe("Ask Mom about Mom’s accounts.");
  });

  it("adds 's after a name that ends in s", () => {
    expect(fillSubjectNameInText("{name's} plan", "James", "'")).toBe(
      "James's plan",
    );
  });

  it("falls back to 'this person' when there is no name", () => {
    expect(fillSubjectNameInText("{name's} plan, for {name}", null, "'")).toBe(
      "This person's plan, for this person",
    );
    expect(fillSubjectNameInText("Ask {name}.", "  ", "'")).toBe(
      "Ask this person.",
    );
  });

  it("capitalizes the fallback at the start of a later sentence", () => {
    expect(
      fillSubjectNameInText(
        "Whatever they decide. {name's} words can help. Ask {name}? {name} knows.",
        null,
        "'",
      ),
    ).toBe(
      "Whatever they decide. This person's words can help. Ask this person? This person knows.",
    );
    expect(
      fillSubjectNameInText("A birthday (or two.) {name} can write.", null),
    ).toBe("A birthday (or two.) This person can write.");
  });

  it("keeps a dollar sign in the name as typed", () => {
    expect(fillSubjectNameInText("Ask {name} first.", "A$&B")).toBe(
      "Ask A$&B first.",
    );
    expect(fillSubjectNameInText("{name's} plan", "$$", "'")).toBe("$$'s plan");
    expect(fillSubjectNameInText("For {name}, always.", "Cash$'")).toBe(
      "For Cash$', always.",
    );
  });

  it("leaves other tokens alone", () => {
    expect(fillSubjectNameInText("Continue {sectionTitle}", "Mom")).toBe(
      "Continue {sectionTitle}",
    );
  });
});

describe("fillSubjectName", () => {
  it("fills nested objects, arrays and string-building functions", () => {
    const wording = {
      title: "{name's} contacts",
      tips: ["Ask {name}.", "No name here."],
      nested: { count: (count: number) => `${count} added for {name}` },
    };

    const filled = fillSubjectName(wording, "Linda");

    expect(filled.title).toBe("Linda's contacts");
    expect(filled.tips).toEqual(["Ask Linda.", "No name here."]);
    expect(filled.nested.count(3)).toBe("3 added for Linda");
    // The source wording is not changed.
    expect(wording.title).toBe("{name's} contacts");
  });

  it("matches the apostrophe style of the wording", () => {
    expect(
      fillSubjectName({ a: "{name's} plan", b: "Don’t rush." }, "Mom").a,
    ).toBe("Mom’s plan");
    expect(
      fillSubjectName({ a: "{name's} plan", b: "Don't rush." }, "Mom").a,
    ).toBe("Mom's plan");
  });
});

describe("caregiver translations", () => {
  /** Every string in a wording object, including function results. */
  function collectStrings(value: unknown): string[] {
    if (typeof value === "string") return [value];
    if (Array.isArray(value)) return value.flatMap(collectStrings);
    if (typeof value === "function") {
      return collectStrings((value as (count: number) => unknown)(2));
    }
    if (value !== null && typeof value === "object") {
      return Object.values(value).flatMap(collectStrings);
    }
    return [];
  }

  const strings = collectStrings(
    getTranslations("en", "caregiver", "present", "Grandpa Joe"),
  );

  it("names the person", () => {
    expect(strings.some((text) => text.includes("Grandpa Joe"))).toBe(true);
  });

  it("leaves no name token unfilled", () => {
    expect(strings.filter((text) => /\{name/.test(text))).toEqual([]);
  });

  it("never doubles the possessive or puts 'your' before the name", () => {
    const awkward = strings.filter((text) =>
      /Grandpa Joe['’]s['’]s|your Grandpa Joe/i.test(text),
    );
    expect(awkward).toEqual([]);
  });

  it("has the same shape as the owner set", () => {
    /** Key paths of a wording object, with array lengths. */
    function shape(value: unknown, path = ""): string[] {
      if (Array.isArray(value)) return [`${path}[${value.length}]`];
      if (value !== null && typeof value === "object") {
        return Object.entries(value).flatMap(([key, inner]) =>
          shape(inner, `${path}.${key}`),
        );
      }
      return [`${path}:${typeof value}`];
    }

    expect(shape(getTranslations("en", "caregiver", "present", "Mom"))).toEqual(
      shape(getTranslations("en", "owner")),
    );
  });
});
