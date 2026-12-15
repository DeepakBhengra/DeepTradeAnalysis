import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Deeppro5WatchProgress } from "./Deeppro5WatchProgress";

describe("Deeppro5WatchProgress", () => {
  it("shows the time bar and which stocks are being read", () => {
    render(
      <Deeppro5WatchProgress
        status={{
          phase: "collecting",
          elapsedMs: 60_000,
          windowMs: 180_000,
          minutes: 5,
          symbolCount: 3,
          sampledSymbols: 1,
          symbols: ["INFY", "TCS", "HDFCBANK"],
          sampledNames: ["INFY"],
          readingSymbols: ["TCS", "HDFCBANK"],
          activity: "quotes",
          note: "Deeppro5 · watching",
        }}
      />,
    );

    expect(screen.getByText("Time 33%")).toBeTruthy();
    expect(screen.getByText("Stocks with a quote 1/3")).toBeTruthy();
    expect(screen.getByText("Reading quotes: TCS, HDFCBANK")).toBeTruthy();
    expect(screen.getByText("INFY")).toBeTruthy();
    expect(screen.getByText("TCS").className).toContain("text-kite-orange");
    expect(screen.getByText("INFY").className).toContain("text-kite-text");
  });
});
