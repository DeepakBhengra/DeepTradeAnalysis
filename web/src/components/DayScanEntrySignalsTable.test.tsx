import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DayScanEntrySignalsTable } from "./DayScanEntrySignalsTable";
import type { DayScanSimulationSignal } from "../types/backtest";

const sampleEntry: DayScanSimulationSignal = {
  date: "2026-05-11",
  strategy: "deepak",
  symbol: "NSE:RELIANCE",
  tradingSymbol: "RELIANCE",
  sector: "IT",
  side: "SELL",
  scenarioNumber: 4,
  scenarioKey: "deepak continue downward direction - 2",
  entryTimeIst: "13:30",
  entryPrice: 1040.25,
  exitTimeIst: null,
  exitPrice: null,
  targetHit: false,
  profit: null,
  profitTarget: 0.7,
  bbMatchType: "crossed",
};

describe("DayScanEntrySignalsTable", () => {
  it("shows empty-state message when there are no entries", () => {
    render(<DayScanEntrySignalsTable entries={[]} simulatedTimeIst={null} />);

    expect(screen.getByText(/No entry signals yet/)).toBeTruthy();
  });

  it("renders strategy column and entry fields", () => {
    render(
      <DayScanEntrySignalsTable entries={[sampleEntry]} simulatedTimeIst="13:30" />,
    );

    expect(screen.getByText("RELIANCE")).toBeTruthy();
    expect(screen.getByText("Deepak")).toBeTruthy();
    expect(screen.getByText("13:30")).toBeTruthy();
    expect(screen.getByText("1040.25")).toBeTruthy();
    expect(screen.getByText("SELL")).toBeTruthy();
  });

  it("filters rows by the selected column", () => {
    const other: DayScanSimulationSignal = {
      ...sampleEntry,
      tradingSymbol: "HDFCBANK",
      symbol: "NSE:HDFCBANK",
      side: "BUY",
      sector: "Bank",
      entryTimeIst: "12:44",
    };
    render(
      <DayScanEntrySignalsTable
        entries={[sampleEntry, other]}
        simulatedTimeIst={null}
      />,
    );

    fireEvent.change(screen.getByLabelText("Contains"), { target: { value: "hdfc" } });
    expect(screen.getByText("HDFCBANK")).toBeTruthy();
    expect(screen.queryByText("RELIANCE")).toBeNull();
    expect(screen.getByText("Showing 1 of 2")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Filter column"), { target: { value: "side" } });
    fireEvent.change(screen.getByLabelText("Contains"), { target: { value: "sell" } });
    expect(screen.getByText("RELIANCE")).toBeTruthy();
    expect(screen.queryByText("HDFCBANK")).toBeNull();
  });
});
