/**
 * Encrypt/decrypt round trip with real Web Crypto (the native module is mocked
 * out elsewhere). Reproduces the wishes cache bug: the server's response to a
 * save carries encrypted fields, so reading `metadata.values` from it directly
 * finds nothing.
 */
// Node's built-in Web Crypto (globalThis.crypto, Node 19+)
jest.mock("react-native-quick-crypto", () => ({
  __esModule: true,
  default: {
    subtle: globalThis.crypto.subtle,
    getRandomValues: (array: Uint8Array) =>
      globalThis.crypto.getRandomValues(array),
  },
}));

// Import after the mock so aes.ts picks up real Web Crypto
import {
  decryptIfEncrypted,
  encryptForCreate,
  encryptForUpdate,
  isEncryptedEntry,
} from "./entryEncryption";

type WhatMatters = { values: string[] };

async function makeDek(): Promise<CryptoKey> {
  return (await globalThis.crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  )) as CryptoKey;
}

/** A wish shaped like the server's response to a create or update. */
async function serverWish(dek: CryptoKey, values: string[]) {
  const encrypted = await encryptForCreate<WhatMatters>(
    { title: "What Matters Most", notes: null, metadata: { values } },
    dek,
  );
  return {
    id: "wish-1",
    taskKey: "wishes.carePrefs.whatMatters",
    ...encrypted,
  };
}

describe("decryptIfEncrypted", () => {
  it("restores choices that the raw server response hides", async () => {
    const dek = await makeDek();
    const raw = await serverWish(dek, ["comfort", "dignity"]);

    // The bug: the form computes `metadata.values ?? []` from the cached
    // wish. The encrypted response nulls out plaintext keys, so that was [].
    expect(isEncryptedEntry(raw)).toBe(true);
    const metadata = raw.metadata as unknown as Partial<WhatMatters> | null;
    expect(metadata?.values ?? []).toEqual([]);

    const cached = await decryptIfEncrypted(raw, dek);
    expect((cached.metadata as unknown as WhatMatters).values).toEqual([
      "comfort",
      "dignity",
    ]);
    expect(cached.title).toBe("What Matters Most");
    expect(cached.id).toBe("wish-1");
  });

  it("decrypts an update response built on top of encrypted metadata", async () => {
    const dek = await makeDek();
    const created = await serverWish(dek, ["comfort"]);
    const updated = await encryptForUpdate<WhatMatters>(
      { metadata: { values: ["comfort", "family"] } },
      created.metadata,
      dek,
    );

    const cached = await decryptIfEncrypted({ ...created, ...updated }, dek);
    expect((cached.metadata as unknown as WhatMatters).values).toEqual([
      "comfort",
      "family",
    ]);
  });

  it("returns plaintext wishes and keyless plans unchanged", async () => {
    const plain = { id: "w", metadata: { values: ["comfort"] } };
    expect(await decryptIfEncrypted(plain, await makeDek())).toBe(plain);

    const raw = await serverWish(await makeDek(), ["comfort"]);
    expect(await decryptIfEncrypted(raw, undefined)).toBe(raw);
  });

  it("throws on the wrong key, so callers refetch instead of caching", async () => {
    const raw = await serverWish(await makeDek(), ["comfort"]);
    await expect(decryptIfEncrypted(raw, await makeDek())).rejects.toThrow();
  });
});
