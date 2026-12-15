import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BbProximityReport } from "../types/dashboard";
import {
  BB_PROXIMITY_LIVE_POLL_MS,
  BB_PROXIMITY_MINUTES_STORAGE_KEY,
} from "../utils/bbProximityInterval";
import { BbProximityCard } from "./BbProximityCard";

vi.mock("../utils/istTime", async () => {
  const actual = await vi.importActual<typeof import("../utils/istTime")>("../utils/istTime");
  return {
    ...actual,
    todayIstDateKey: () => "2026-12-15",
  };
});

const { fetchBbProximityMock } = vi.hoisted(() => ({
  fetchBbProximityMock: vi.fn(),
}));

vi.mock("../api/client", () => ({
  fetchBbProximity: fetchBbProximityMock,
}));

function report(timeIst: string, intervalMinutes: 5 | 10 | 15): BbProximityReport {
  return {
    dateKey: "2026-12-11",
    intervalMinutes,
    thresholdPct: 0.3,
    topMatches: [
      {
        timeIst,
        intervalLabel: `${intervalMinutes}m candle ${timeIst} IST`,
        price: 150.65,
        bbLevel: 150.63,
        gapPct: 0.016,
        matchType: "crossed",
        isSessionExtreme: false,
        candleColor: "green",
        high: 150.65,
        low: 149.61,
        bbUpper: 150.63,
        bbLower: 147.94,
      },
    ],
    bottomMatches: [],
  };
}

describe("BbProximityCard", () => {
  beforeEach(() => {
    localStorage.removeItem(BB_PROXIMITY_MINUTES_STORAGE_KEY);
    fetchBbProximityMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the 15-minute dashboard scan until another candle size is chosen", async () => {
    fetchBbProximityMock.mockResolvedValue(report("09:20", 5));
    render(
      <BbProximityCard
        bbProximity={report("14:00", 15)}
        analysisDate="2026-12-11"
        symbol="RELIANCE"
      />,
    );

    expect(screen.getByRole("heading", { name: "BB Proximity (15m IST)" })).toBeTruthy();
    expect(screen.getByText("14:00 IST")).toBeTruthy();
    expect(fetchBbProximityMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Candle"), { target: { value: "5" } });

    expect(screen.getByRole("heading", { name: "BB Proximity (5m IST)" })).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText("09:20 IST")).toBeTruthy();
    });
    expect(screen.queryByText("14:00 IST")).toBeNull();
    expect(fetchBbProximityMock).toHaveBeenCalledWith({
      symbol: "RELIANCE",
      analysisDate: "2026-12-11",
      minutes: 5,
      throughTimeIst: undefined,
    });
    expect(localStorage.getItem(BB_PROXIMITY_MINUTES_STORAGE_KEY)).toBe("5");
  });

  it("requests 10-minute candles and keeps the choice", async () => {
    localStorage.setItem(BB_PROXIMITY_MINUTES_STORAGE_KEY, "10");
    fetchBbProximityMock.mockResolvedValue(report("09:25", 10));

    render(
      <BbProximityCard
        bbProximity={report("14:00", 15)}
        analysisDate="2026-12-11"
        symbol="NSE:INFY"
        throughTimeIst="11:00"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("09:25 IST")).toBeTruthy();
    });
    expect(fetchBbProximityMock).toHaveBeenCalledWith({
      symbol: "INFY",
      analysisDate: "2026-12-11",
      minutes: 10,
      throughTimeIst: "11:00",
    });
  });

  it("reloads today's scan in place so the next candle appears without a page refresh", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    localStorage.setItem(BB_PROXIMITY_MINUTES_STORAGE_KEY, "5");
    let resolveNext: (value: BbProximityReport) => void = () => {};
    fetchBbProximityMock
      .mockResolvedValueOnce(report("09:25", 5))
      .mockImplementationOnce(
        () =>
          new Promise<BbProximityReport>((resolve) => {
            resolveNext = resolve;
          }),
      );

    render(
      <BbProximityCard
        bbProximity={report("14:00", 15)}
        analysisDate="2026-12-15"
        symbol="PNB"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("09:25 IST")).toBeTruthy();
    });

    await act(async () => {
      vi.advanceTimersByTime(BB_PROXIMITY_LIVE_POLL_MS);
    });

    expect(screen.getByText("09:25 IST")).toBeTruthy();
    expect(screen.queryByText(/Loading 5m BB proximity/)).toBeNull();

    await act(async () => {
      resolveNext(report("09:30", 5));
    });

    expect(screen.getByText("09:30 IST")).toBeTruthy();
    expect(screen.queryByText("09:25 IST")).toBeNull();
    expect(fetchBbProximityMock).toHaveBeenCalledTimes(2);
  });

  it("pauses the live reload on another tab and keeps the rows until the dashboard returns", async () => {
    localStorage.setItem(BB_PROXIMITY_MINUTES_STORAGE_KEY, "5");
    fetchBbProximityMock.mockResolvedValue(report("09:25", 5));
    const view = render(
      <BbProximityCard
        bbProximity={report("14:00", 15)}
        analysisDate="2026-12-15"
        symbol="PNB"
        active
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("09:25 IST")).toBeTruthy();
    });
    expect(fetchBbProximityMock).toHaveBeenCalledTimes(1);

    view.rerender(
      <BbProximityCard
        bbProximity={report("14:00", 15)}
        analysisDate="2026-12-15"
        symbol="PNB"
        active={false}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchBbProximityMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText("09:25 IST")).toBeTruthy();

    fetchBbProximityMock.mockResolvedValue(report("09:30", 5));
    view.rerender(
      <BbProximityCard
        bbProximity={report("14:00", 15)}
        analysisDate="2026-12-15"
        symbol="PNB"
        active
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("09:30 IST")).toBeTruthy();
    });
    expect(screen.queryByText(/Loading 5m BB proximity/)).toBeNull();
    expect(fetchBbProximityMock).toHaveBeenCalledTimes(2);
  });

  it("shows the dashboard 15-minute scan while today's 15-minute reload is in flight", async () => {
    localStorage.setItem(BB_PROXIMITY_MINUTES_STORAGE_KEY, "5");
    let resolveFifteen: (value: BbProximityReport) => void = () => {};
    fetchBbProximityMock.mockImplementation((args: { minutes: number }) => {
      if (args.minutes === 15) {
        return new Promise<BbProximityReport>((resolve) => {
          resolveFifteen = resolve;
        });
      }
      return Promise.resolve(report("09:25", 5));
    });

    render(
      <BbProximityCard
        bbProximity={report("14:00", 15)}
        analysisDate="2026-12-15"
        symbol="PNB"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("09:25 IST")).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText("Candle"), { target: { value: "15" } });

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "BB Proximity (15m IST)" })).toBeTruthy();
      expect(screen.getByText("14:00 IST")).toBeTruthy();
    });
    expect(screen.queryByText("09:25 IST")).toBeNull();

    await act(async () => {
      resolveFifteen(report("10:00", 15));
    });

    expect(screen.getByText("10:00 IST")).toBeTruthy();
    expect(screen.queryByText("14:00 IST")).toBeNull();
  });
});
