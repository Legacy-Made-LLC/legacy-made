import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentType } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import GuidedMessage from "@/app/(app)/guide/legacy/[sectionId]/[taskId]/[entryId]";
import GuidedEntry from "@/app/(app)/guide/vault/[sectionId]/[taskId]/[entryId]";
import { queryKeys } from "@/lib/queryKeys";

// The two guided screens that open a saved item, with the app's own list
// queries. Stand-ins: the server, the form itself, and what's drawn.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const PLAN_ID = "plan-1";
const mockGuideKey = "digital.email";
const mockListByTaskKey = jest.fn<Promise<{ id: string }[]>, string[]>();
const mockDismissTo = jest.fn();

jest.mock("react-native", () => ({
  ActivityIndicator: "ActivityIndicator",
  StyleSheet: { create: (styles: unknown) => styles },
  Text: "Text",
  View: "View",
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaInsetsContext: { Provider: "SafeAreaInsetsProvider" },
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("react-native-keyboard-controller", () => ({
  useKeyboardState: () => false,
}));
jest.mock("expo-router", () => ({
  Redirect: "Redirect",
  useLocalSearchParams: () => ({ guideKey: mockGuideKey, entryId: "item-1" }),
  useRouter: () => ({ dismissTo: mockDismissTo }),
}));
jest.mock("./ui", () => ({ GuideButton: "GuideButton", textStyles: {} }));
jest.mock("@/lib/guidance/flag", () => ({ GUIDED_PLANNING: true }));
jest.mock("@/data/PlanProvider", () => ({
  usePlan: () => ({ planId: "plan-1" }),
}));
jest.mock("@/lib/crypto/CryptoProvider", () => ({
  useOptionalCrypto: () => null,
}));
jest.mock("@/api", () => ({
  useApi: () => ({
    entries: { listByTaskKey: mockListByTaskKey },
    messages: { listByTaskKey: mockListByTaskKey },
  }),
}));
jest.mock("@/hooks/queries", () => ({
  ...jest.requireActual("@/hooks/queries/useEntriesQuery"),
  ...jest.requireActual("@/hooks/queries/useMessagesQuery"),
}));
jest.mock("@/app/(app)/vault/[sectionId]/[taskId]/[entryId]", () => ({
  __esModule: true,
  default: "Form",
}));
jest.mock("@/app/(app)/legacy/[sectionId]/[taskId]/[entryId]", () => ({
  __esModule: true,
  default: "Form",
}));

let client: QueryClient;
let screen: ReactTestRenderer;

const settle = () => act(async () => new Promise((r) => setTimeout(r, 20)));

async function open(Screen: ComponentType) {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  await act(async () => {
    screen = create(
      <QueryClientProvider client={client}>
        <Screen />
      </QueryClientProvider>,
    );
  });
  await settle();
}

const shows = (type: string) =>
  screen.root.findAll((node) => String(node.type) === type).length > 0;
const button = (title: string) =>
  screen.root.findAll((node) => node.props.title === title)[0];
const tap = async (title: string) => {
  await act(async () => button(title).props.onPress());
  await settle();
};

describe.each([
  ["information", GuidedEntry, queryKeys.entries.byTaskKey],
  ["message", GuidedMessage, queryKeys.messages.byTaskKey],
])("a guided step on a saved %s item", (_kind, Screen, listKey) => {
  const savedList = () => client.getQueryData(listKey(PLAN_ID, mockGuideKey));

  beforeEach(() => {
    mockListByTaskKey.mockReset();
    mockDismissTo.mockReset();
  });
  afterEach(async () => {
    await act(async () => screen.unmount());
    client.clear();
  });

  // The form saves an edit by finding the item in this list. Without the list,
  // what someone typed was lost.
  it("doesn't show the form until the item's list is loaded", async () => {
    let answer!: (items: { id: string }[]) => void;
    mockListByTaskKey.mockReturnValue(new Promise((r) => (answer = r)));
    await open(Screen);

    expect(shows("Form")).toBe(false);
    expect(button("Done")).toBeUndefined();

    await act(async () => answer([{ id: "item-1" }]));
    await settle();

    expect(shows("Form")).toBe(true);
    expect(savedList()).toEqual([{ id: "item-1" }]);
    expect(mockListByTaskKey).toHaveBeenCalledWith(PLAN_ID, mockGuideKey);
  });

  it("offers another try, not the form, when the list can't load", async () => {
    mockListByTaskKey.mockRejectedValueOnce(new Error("offline"));
    mockListByTaskKey.mockResolvedValueOnce([{ id: "item-1" }]);
    await open(Screen);

    expect(shows("Form")).toBe(false);
    await tap("Try again");

    expect(shows("Form")).toBe(true);
  });

  it("goes to what's next for this item on Done", async () => {
    mockListByTaskKey.mockResolvedValue([{ id: "item-1" }]);
    await open(Screen);
    await tap("Done");

    expect(mockDismissTo).toHaveBeenCalledWith(
      expect.stringContaining(`go=done&key=${mockGuideKey}&item=item-1`),
    );
  });
});
