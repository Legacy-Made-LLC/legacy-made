import { missingToFinish } from "../finishItem";
import { readEvidence, type SavedItem } from "./engine";

/** The least each section needs before the guide calls it ready. */
const READY: [string, SavedItem][] = [
  ["contacts.primary", item({ firstName: "Ana", phone: "555" })],
  ["contacts.backup", item({ firstName: "Ana", email: "a@b.co" })],
  ["people", item({ firstName: "Ana", reason: "Neighbor" })],
  ["financial", item({ institution: "Chase" })],
  ["insurance", item({ provider: "State Farm", policyNumber: "1" })],
  ["documents.legal", item({ location: "Safe" })],
  ["documents.legal", { ...item({}), files: 1 }],
  ["documents.other", { ...item({}), files: 1 }],
  ["property", item({ addressDescription: "123 Main St" })],
  ["pets", { ...item({ designatedCaretaker: "Ana" }), title: "Luna" }],
  ["digital.email", item({ username: "a@b.co", notes: "Notebook" })],
  ["digital.passwords", item({ notes: "Notebook" })],
  ["digital.devices", item({ service: "Apple", notes: "Notebook" })],
  ["digital.social", item({ service: "Facebook" })],
  ["messages.people", item({ recipientName: "Ben", writtenMessage: "Hi" })],
  ["messages.future", item({ occasion: "Wedding", writtenMessage: "Hi" })],
];

function item(metadata: Record<string, unknown>): SavedItem {
  return { title: "Draft", notes: null, metadata };
}

// "Done" leaves an item a draft when it can't be finished, and a draft is
// never ready. So the finish rule must not ask for more than the guide does.
it.each(READY)("%s: ready in the guide can also be finished", (key, saved) => {
  expect(readEvidence(key, [saved]).level).toBe("usable");
  expect(missingToFinish(key, saved)).toBeNull();
});
