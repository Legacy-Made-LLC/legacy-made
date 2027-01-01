import { QueryClient } from "@tanstack/react-query";

import { logger } from "@/lib/logger";

import { useSetProgressIfNew } from "./useProgressMutations";

const mockPlan = { planId: "plan-1", isReadOnly: false };
const mockUpsert = jest.fn();
jest.mock("@/data/PlanProvider", () => ({ usePlan: () => mockPlan }));
jest.mock("@/api", () => ({
  useApi: () => ({ progress: { upsert: mockUpsert } }),
}));
jest.mock("@/lib/logger", () => ({ logger: { error: jest.fn() } }));
// Lets the hook run as a plain function, without a screen around it
jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useCallback: (callback: unknown) => callback,
}));
jest.mock("@tanstack/react-query", () => ({
  ...jest.requireActual("@tanstack/react-query"),
  useQueryClient: () => mockQueryClient,
}));
const mockQueryClient = new QueryClient();

function OpenList({ isReadOnly }: { isReadOnly: boolean }) {
  mockPlan.isReadOnly = isReadOnly;
  return useSetProgressIfNew().setIfNew("financial");
}

describe("marking a task as started", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQueryClient.clear();
  });

  it("saves it for someone who can edit the plan", async () => {
    await OpenList({ isReadOnly: false });
    expect(mockUpsert).toHaveBeenCalledWith("plan-1", "financial", {
      status: "in_progress",
    });
  });

  it("saves nothing for someone who can only view the plan", async () => {
    await OpenList({ isReadOnly: true });
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("logs a failed save instead of throwing", async () => {
    mockUpsert.mockRejectedValueOnce(new Error("offline"));
    await OpenList({ isReadOnly: false });
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});
