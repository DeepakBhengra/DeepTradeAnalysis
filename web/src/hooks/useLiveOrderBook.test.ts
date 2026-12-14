import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearOrderBookSessionMemory,
  patchOrderBookSession,
} from "../utils/orderBookSessionCache";
import { useLiveOrderBook } from "./useLiveOrderBook";

vi.mock("../api/client", () => ({
  fetchLiveOrderBook: vi.fn(),
}));

import { fetchLiveOrderBook } from "../api/client";

const fetchLiveOrderBookMock = vi.mocked(fetchLiveOrderBook);

describe("useLiveOrderBook", () => {
  beforeEach(() => {
    clearOrderBookSessionMemory();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.clearAllMocks();
    clearOrderBookSessionMemory();
    sessionStorage.clear();
  });

  it("loads a snapshot for the given symbol", async () => {
    fetchLiveOrderBookMock.mockResolvedValue({
      symbol: "NSE:TCS",
      lastPrice: 2388,
      buyQuantity: 10,
      sellQuantity: 12,
      bidOrders: 1,
      offerOrders: 1,
      bids: [{ price: 2387, orders: 1, quantity: 10 }],
      offers: [{ price: 2388, orders: 1, quantity: 12 }],
      rows: [
        {
          bid: { price: 2387, orders: 1, quantity: 10 },
          offer: { price: 2388, orders: 1, quantity: 12 },
        },
      ],
    });

    const { result } = renderHook(() => useLiveOrderBook("TCS", true));

    await waitFor(() => {
      expect(result.current.data?.symbol).toBe("NSE:TCS");
    });
    expect(fetchLiveOrderBookMock).toHaveBeenCalledWith("TCS");
    expect(result.current.error).toBeNull();
  });

  it("does not fetch when disabled", async () => {
    const { result } = renderHook(() => useLiveOrderBook("TCS", false));

    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchLiveOrderBookMock).not.toHaveBeenCalled();
    expect(result.current.data).toBeNull();
  });

  it("keeps the last snapshot when polling is paused", async () => {
    fetchLiveOrderBookMock.mockResolvedValue({
      symbol: "NSE:TCS",
      lastPrice: 2388,
      buyQuantity: 10,
      sellQuantity: 12,
      bidOrders: 1,
      offerOrders: 1,
      bids: [{ price: 2387, orders: 1, quantity: 10 }],
      offers: [{ price: 2388, orders: 1, quantity: 12 }],
      rows: [
        {
          bid: { price: 2387, orders: 1, quantity: 10 },
          offer: { price: 2388, orders: 1, quantity: 12 },
        },
      ],
    });

    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) => useLiveOrderBook("TCS", enabled),
      { initialProps: { enabled: true } },
    );

    await waitFor(() => {
      expect(result.current.data?.symbol).toBe("NSE:TCS");
    });

    rerender({ enabled: false });
    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.data?.symbol).toBe("NSE:TCS");
    expect(result.current.data?.lastPrice).toBe(2388);
  });

  it("does not poll while the document is hidden", async () => {
    vi.useFakeTimers();
    fetchLiveOrderBookMock.mockResolvedValue({
      symbol: "NSE:TCS",
      lastPrice: 2388,
      buyQuantity: 10,
      sellQuantity: 12,
      bidOrders: 1,
      offerOrders: 1,
      bids: [{ price: 2387, orders: 1, quantity: 10 }],
      offers: [{ price: 2388, orders: 1, quantity: 12 }],
      rows: [
        {
          bid: { price: 2387, orders: 1, quantity: 10 },
          offer: { price: 2388, orders: 1, quantity: 12 },
        },
      ],
    });

    const { result } = renderHook(() => useLiveOrderBook("TCS", true));
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.data?.symbol).toBe("NSE:TCS");
    const callsWhileVisible = fetchLiveOrderBookMock.mock.calls.length;

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    await act(async () => {
      vi.advanceTimersByTime(3_000);
      await Promise.resolve();
    });
    expect(fetchLiveOrderBookMock.mock.calls.length).toBe(callsWhileVisible);
    expect(result.current.data?.lastPrice).toBe(2388);

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchLiveOrderBookMock.mock.calls.length).toBe(callsWhileVisible);

    vi.useRealTimers();
  });

  it("does not fetch again when polling resumes or the page reloads with a saved book", async () => {
    const snapshot = {
      symbol: "NSE:TCS",
      lastPrice: 2388,
      buyQuantity: 10,
      sellQuantity: 12,
      bidOrders: 1,
      offerOrders: 1,
      bids: [{ price: 2387, orders: 1, quantity: 10 }],
      offers: [{ price: 2388, orders: 1, quantity: 12 }],
      rows: [
        {
          bid: { price: 2387, orders: 1, quantity: 10 },
          offer: { price: 2388, orders: 1, quantity: 12 },
        },
      ],
    };
    fetchLiveOrderBookMock.mockResolvedValue(snapshot);

    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) => useLiveOrderBook("TCS", enabled),
      { initialProps: { enabled: true } },
    );
    await waitFor(() => {
      expect(result.current.data?.lastPrice).toBe(2388);
    });
    const calls = fetchLiveOrderBookMock.mock.calls.length;

    rerender({ enabled: false });
    rerender({ enabled: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchLiveOrderBookMock.mock.calls.length).toBe(calls);
    expect(result.current.data?.lastPrice).toBe(2388);

    patchOrderBookSession("TCS", { snapshot });
    const restored = renderHook(() => useLiveOrderBook("TCS", true));
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchLiveOrderBookMock.mock.calls.length).toBe(calls);
    expect(restored.result.current.data?.symbol).toBe("NSE:TCS");
  });
});
