import {
  deleteRecoveryDocument,
  nameRecoveryDocument,
} from "./recoveryDocumentFile";

const mockFiles = new Map<string, string>();
jest.mock("expo-file-system", () => ({
  Paths: { cache: "cache" },
  File: class {
    uri: string;
    constructor(...parts: string[]) {
      this.uri = parts.join("/");
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    delete() {
      if (!mockFiles.delete(this.uri)) throw new Error("No such file");
    }
    move(to: { uri: string }) {
      if (mockFiles.has(to.uri)) throw new Error("File already exists");
      mockFiles.set(to.uri, mockFiles.get(this.uri)!);
      mockFiles.delete(this.uri);
      this.uri = to.uri;
    }
  },
}));

describe("recovery document file", () => {
  beforeEach(() => mockFiles.clear());

  it("gives the PDF a name people can recognize", () => {
    mockFiles.set("cache/Print/995FAD19.pdf", "words");
    const uri = nameRecoveryDocument("cache/Print/995FAD19.pdf");
    expect(uri).toBe("cache/Legacy Made Recovery Document.pdf");
    expect([...mockFiles]).toEqual([[uri, "words"]]);
  });

  it("replaces an older document", () => {
    mockFiles.set("cache/Legacy Made Recovery Document.pdf", "old words");
    mockFiles.set("cache/Print/2.pdf", "new words");
    const uri = nameRecoveryDocument("cache/Print/2.pdf");
    expect([...mockFiles]).toEqual([[uri, "new words"]]);
  });

  it("leaves no copy behind, and doesn't mind if there is none", () => {
    mockFiles.set("cache/Legacy Made Recovery Document.pdf", "words");
    deleteRecoveryDocument();
    deleteRecoveryDocument();
    expect(mockFiles.size).toBe(0);
  });
});
