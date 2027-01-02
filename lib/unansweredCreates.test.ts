import { ApiClientError } from "@/api/errors";

import {
  toUpdateRequest,
  UnansweredCreates,
  type ItemContent,
} from "./unansweredCreates";

const answerLost = new Error("Request timeout");

/** A server that stores items, and can lose its answer or refuse. */
function setUp() {
  const items: (ItemContent & { id: string })[] = [];
  const creates = new UnansweredCreates();
  const save = (
    item: ItemContent,
    goesWrong?: "never sent" | "answer lost" | Error,
    planId = "mine",
  ) =>
    creates.createOnce({
      planId,
      item,
      list: async () => structuredClone(items),
      create: async () => {
        if (goesWrong === "never sent") throw answerLost;
        if (goesWrong instanceof Error) throw goesWrong;
        const id = item.id ?? `srv-${items.length + 1}`;
        if (items.some((i) => i.id === id)) {
          throw new ApiClientError("Internal server error", 500);
        }
        items.push({ ...item, id });
        if (goesWrong === "answer lost") throw answerLost;
        return id;
      },
      update: async (id) => {
        const at = items.findIndex((i) => i.id === id);
        items[at] = { ...item, id };
        return id;
      },
    });
  return { items, creates, save };
}

const say = (text: string, id?: string): ItemContent => ({
  ...(id ? { id } : {}),
  title: "T",
  metadata: { text, chosen: undefined },
});
const texts = (items: ItemContent[]) =>
  items.map((i) => (i.metadata as { text: string }).text);

describe("UnansweredCreates", () => {
  it.each([undefined, "uuid-1"])(
    "updates the one an unanswered create made (id %s)",
    async (id) => {
      const { items, save } = setUp();
      await expect(save(say("first", id), "answer lost")).rejects.toBe(
        answerLost,
      );
      await save(say("first and more", id));
      expect(texts(items)).toEqual(["first and more"]);
    },
  );

  it("creates it if the first try never arrived", async () => {
    const { items, save } = setUp();
    await expect(save(say("first"), "never sent")).rejects.toBe(answerLost);
    await save(say("first and more"));
    expect(texts(items)).toEqual(["first and more"]);
  });

  it("leaves what someone else wrote alone", async () => {
    const { items, creates, save } = setUp();
    await expect(save(say("mine"), "never sent")).rejects.toBe(answerLost);
    items.push({ id: "w9", ...say("theirs") });
    expect(creates.includes("mine", items[0])).toBe(false);
    await save(say("mine"));
    expect(texts(items)).toEqual(["theirs", "mine"]);
  });

  it("goes by the id where there is one, even if two items say the same", async () => {
    const { items, save } = setUp();
    items.push({ id: "older", ...say("Savings") });
    await expect(save(say("Savings", "new"), "never sent")).rejects.toBe(
      answerLost,
    );
    await save(say("Savings, joint", "new"));
    expect(texts(items)).toEqual(["Savings", "Savings, joint"]);
  });

  it("forgets a create the server refused, and one from another plan", async () => {
    const { creates, save } = setUp();
    const refused = new ApiClientError("Forbidden", 403);
    await expect(save(say("a"), refused)).rejects.toBe(refused);
    expect(creates.includes("mine", say("a"))).toBe(false);

    await expect(save(say("b"), "never sent", "moms")).rejects.toBe(answerLost);
    expect(creates.includes("mine", say("b"))).toBe(false);
    expect(creates.includes("moms", say("b"))).toBe(true);
  });

  it("recognizes the same words with their keys in another order", async () => {
    const { creates, save } = setUp();
    await expect(
      save({ metadata: { a: 1, b: [{ c: 2, d: 3 }] } }, "never sent"),
    ).rejects.toBe(answerLost);
    expect(
      creates.includes("mine", {
        id: "x",
        title: null,
        notes: null,
        metadata: { b: [{ d: 3, c: 2 }], a: 1 },
      }),
    ).toBe(true);
  });
});

it("an update says nothing about the item's id, plan or page", () => {
  expect(
    toUpdateRequest({ id: "1", planId: "p", taskKey: "t", title: null }),
  ).toEqual({ title: null });
});
