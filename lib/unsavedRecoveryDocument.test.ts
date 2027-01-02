import type { DekRecord } from "@/api/keys";

import {
  clearUnsavedDocument,
  noteUnsavedCopies,
  noteUnsavedDocument,
  withoutUnsavedDocuments,
} from "./unsavedRecoveryDocument";

const mockStore = new Map<string, string>();
jest.mock("@/lib/kv", () => ({
  globalStorage: {
    getString: (key: string) => mockStore.get(key),
    set: (key: string, value: string) => mockStore.set(key, value),
    remove: (key: string) => mockStore.delete(key),
  },
}));
jest.mock("@/lib/logger", () => ({ logger: { error: jest.fn() } }));

const copy = (
  id: string,
  planId = "mine",
  dekType: DekRecord["dekType"] = "recovery",
): DekRecord => ({
  id,
  planId,
  dekType,
  ownerId: "me",
  recipientId: "me",
  encryptedDek: "",
  keyVersion: 1,
  createdAt: "",
  updatedAt: "",
});
const counted = (...records: DekRecord[]) =>
  withoutUnsavedDocuments(records).map((r) => r.id);

describe("unsaved recovery documents", () => {
  beforeEach(() => mockStore.clear());

  it("counts documents it knows nothing about", () => {
    expect(counted(copy("a"), copy("e", "mine", "escrow"))).toEqual(["a", "e"]);
  });

  it("doesn't count a new one until the person has the words", () => {
    noteUnsavedDocument(["mine"], []);
    noteUnsavedCopies("mine", [copy("new")]);
    expect(counted(copy("new"))).toEqual([]);
    clearUnsavedDocument(["mine"]);
    expect(counted(copy("new"))).toEqual(["new"]);
  });

  it("doesn't count one whose answer never came", () => {
    noteUnsavedDocument(["mine"], []);
    expect(counted(copy("new"))).toEqual([]);
  });

  it("still counts the old one if the new one never got stored", () => {
    noteUnsavedDocument(["mine"], [copy("old")]);
    expect(counted(copy("old"))).toEqual(["old"]);
  });

  it("doesn't count an unsaved one after a second try fails", () => {
    noteUnsavedDocument(["mine"], []);
    noteUnsavedCopies("mine", [copy("first")]);
    noteUnsavedDocument(["mine"], [copy("first")]);
    expect(counted(copy("first"))).toEqual([]);
  });

  it("counts one made later on another phone", () => {
    noteUnsavedDocument(["mine"], []);
    noteUnsavedCopies("mine", [copy("ours")]);
    expect(counted(copy("theirs"))).toEqual(["theirs"]);
  });

  it("keeps plans and other kinds of backup apart", () => {
    noteUnsavedDocument(["mine"], []);
    expect(
      counted(copy("new"), copy("moms", "mom"), copy("e", "mine", "escrow")),
    ).toEqual(["moms", "e"]);
  });
});
