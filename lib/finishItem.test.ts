import { vaultSections } from "@/constants/vault-structure";
import { missingToComplete, missingToFinish } from "./finishItem";

/** What each form saves when nothing was typed, with its preset choices. */
const BLANK: Record<
  string,
  { title: string; notes: null; metadata: Record<string, unknown> }
> = {
  "contacts.primary": blank({
    firstName: "",
    lastName: "",
    relationship: "",
    phone: "",
    isPrimary: false,
  }),
  "contacts.backup": blank({ firstName: "", lastName: "", phone: "" }),
  people: blank({ firstName: "", lastName: "", phone: "" }),
  financial: blank({ institution: "", accountTypes: ["Other"], notes: null }),
  insurance: blank({ provider: "", policyType: "Life" }, "Life"),
  "documents.legal": blank({ documentType: "Will", location: "" }, "Will"),
  "documents.other": blank(
    { documentType: "Birth Certificate", location: "" },
    "Birth Certificate",
  ),
  property: blank(
    { responsibilityType: "Primary Home", ownership: "Own", notes: null },
    "Primary Home",
  ),
  pets: blank({ species: "Dog", breed: null }),
  "digital.email": blank({ service: "", importance: "Medium", notes: null }),
  "digital.passwords": blank({ service: "", importance: "Medium" }),
  "digital.devices": blank({ service: "", importance: "Medium" }),
  "digital.social": blank({ service: "", importance: "Medium" }),
  "messages.people": blank({ recipientName: "", messageType: "written" }),
  "messages.future": blank({ occasion: "", messageType: "written" }),
};

function blank(metadata: Record<string, unknown>, title = "Draft") {
  return { title, notes: null, metadata };
}

/** One detail that is enough on its own, per section. */
const ENOUGH: [string, object][] = [
  ["contacts.primary", { metadata: { firstName: "Ana" } }],
  ["contacts.backup", { metadata: { lastName: "Chen" } }],
  ["people", { metadata: { firstName: "Ana" } }],
  ["financial", { metadata: { institution: "Chase" } }],
  ["insurance", { metadata: { provider: "State Farm" } }],
  ["documents.legal", { metadata: { location: "Home safe" } }],
  ["documents.legal", { files: 1 }],
  ["documents.other", { files: 1 }],
  ["property", { metadata: { addressDescription: "123 Main St" } }],
  ["property", { metadata: { keyLocation: "With Susan" } }],
  ["pets", { title: "Luna" }],
  ["digital.email", { title: "Personal email" }],
  ["digital.passwords", { notes: "Notebook in the desk" }],
  ["digital.devices", { title: "iPhone" }],
  ["digital.social", { metadata: { service: "Facebook" } }],
  ["messages.people", { metadata: { recipientName: "Ben" } }],
  ["messages.future", { metadata: { occasion: "Wedding" } }],
];

describe("missingToFinish", () => {
  it.each(Object.keys(BLANK))("asks for something on a blank %s", (key) => {
    expect(missingToFinish(key, BLANK[key])).toMatch(/^Add .* first$/);
  });

  it.each(ENOUGH)("lets %s finish with %j", (key, detail) => {
    const item = BLANK[key];
    const { metadata, ...rest } = detail as { metadata?: object };
    expect(
      missingToFinish(key, {
        ...item,
        ...rest,
        metadata: { ...item.metadata, ...metadata },
      }),
    ).toBeNull();
  });

  it("doesn't count spaces", () => {
    expect(
      missingToFinish("financial", blank({ institution: "   " })),
    ).not.toBeNull();
    expect(missingToFinish("pets", blank({}, "  "))).not.toBeNull();
  });

  it("never calls an item missing when this device can't open it", () => {
    expect(
      missingToFinish("financial", blank({ isEncrypted: true })),
    ).toBeNull();
  });

  it("has a rule for every list section", () => {
    const keys = vaultSections.flatMap((s) => s.tasks.map((t) => t.taskKey));
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.filter((key) => !BLANK[key])).toEqual([]);
  });
});

describe("missingToComplete", () => {
  const chase = blank({ institution: "Chase" });

  it("asks when every item in the section is blank", () => {
    expect(
      missingToComplete("financial", [BLANK.financial, BLANK.financial]),
    ).toBe("Add the bank or institution first");
  });

  it("allows it once one item says what it is", () => {
    expect(missingToComplete("financial", [BLANK.financial, chase])).toBeNull();
  });

  it("leaves sections without a list alone", () => {
    expect(missingToComplete("messages.story", [])).toBeNull();
  });
});
