import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DashboardPayload } from "../types/dashboard";
import {
  clearDashboardViewMemory,
  writeDashboardView,
} from "../utils/dashboardViewCache";
import { useDashboardData } from "./useDashboardData";

vi.mock("../api/client", () => ({
  fetchDashboard: vi.fn(),
}));

import { fetchDashboard } from "../api/client";

const fetchDashboardMock = vi.mocked(fetchDashboard);

function payload(overrides: Partial<DashboardPayload> = {}): DashboardPayload {
  return {
    symbol: "NSE:PNB",
    interval: "15m",
    updatedAt: "2026-12-14T14:23:00.000Z",
    latestClosedAt: "2026-12-14T09:45:00.000Z",
    candleCount: 25,
    decision: "HOLD",
    reasons: ["Avoid"],
    close: 144.18,
    confidence: null,
    volumeFlags: null,
    depth: null,
    sidewaysTrend: null,
    sidewaysDebug: null,
    bbProximity: null,
    deepakDecision: null,
    deepak2Decision: null,
    deepproDecision: null,
    deeppro1Decision: null,
    rulePnbDecision: null,
    ruleSunpharmaDecision: null,
    favourableSymbolDecision: null,
    favourableSymbolRuleId: null,
    analysisDate: "2026-12-14",
    mode: "historical",
    series: [],
    ...overrides,
  };
}

describe("useDashboardData", () => {
  beforeEach(() => {
    fetchDashboardMock.mockReset();
    sessionStorage.clear();
    clearDashboardViewMemory();
  });

  it("fetches when this symbol and date have not been loaded", async () => {
    fetchDashboardMock.mockResolvedValue(payload());

    const { result } = renderHook(() => useDashboardData("PNB", "2026-12-14"));

    await waitFor(() => {
      expect(result.current.data?.close).toBe(144.18);
    });
    expect(fetchDashboardMock).toHaveBeenCalledTimes(1);
    expect(fetchDashboardMock).toHaveBeenCalledWith("PNB", "2026-12-14");
    expect(result.current.loading).toBe(false);
  });

  it("shows the saved dashboard and does not fetch again after a remount", async () => {
    writeDashboardView("PNB", "2026-12-14", payload({ close: 144.18 }));

    const first = renderHook(() => useDashboardData("PNB", "2026-12-14"));
    expect(first.result.current.data?.close).toBe(144.18);
    expect(first.result.current.loading).toBe(false);
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchDashboardMock).not.toHaveBeenCalled();
    first.unmount();

    const second = renderHook(() => useDashboardData("PNB", "2026-12-14"));
    expect(second.result.current.data?.candleCount).toBe(25);
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchDashboardMock).not.toHaveBeenCalled();
  });

  it("fetches when the symbol changes and keeps the last frame if that fetch fails", async () => {
    fetchDashboardMock.mockResolvedValueOnce(payload());
    const { result, rerender } = renderHook(
      ({ symbol }: { symbol: string }) => useDashboardData(symbol, "2026-12-14"),
      { initialProps: { symbol: "PNB" } },
    );

    await waitFor(() => {
      expect(result.current.data?.symbol).toBe("NSE:PNB");
    });

    fetchDashboardMock.mockRejectedValueOnce(new Error("offline"));
    rerender({ symbol: "TCS" });

    await waitFor(() => {
      expect(result.current.error).toBe("offline");
    });
    expect(fetchDashboardMock).toHaveBeenLastCalledWith("TCS", "2026-12-14");
    expect(result.current.data).toBeNull();

    fetchDashboardMock.mockResolvedValueOnce(payload({ symbol: "NSE:TCS", close: 3100 }));
    rerender({ symbol: "INFY" });
    await waitFor(() => {
      expect(result.current.data?.close).toBe(3100);
    });

    fetchDashboardMock.mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.data?.close).toBe(3100);
    expect(result.current.error).toBe("offline");
  });

  it("still fetches when Refresh is pressed on a restored view", async () => {
    writeDashboardView("PNB", "2026-12-14", payload({ close: 144.18 }));
    fetchDashboardMock.mockResolvedValue(payload({ close: 145 }));

    const { result } = renderHook(() => useDashboardData("PNB", "2026-12-14"));
    expect(fetchDashboardMock).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.refresh();
    });

    expect(fetchDashboardMock).toHaveBeenCalledTimes(1);
    expect(result.current.data?.close).toBe(145);
  });
});
