import { describe, expect, it } from "vitest";
import {
  buildDeeppro6DayReportXml,
  deeppro6DayReportFilename,
  type Deeppro6DayReportTrade,
} from "./deeppro6DayReport";

const trade = (overrides: Partial<Deeppro6DayReportTrade> = {}): Deeppro6DayReportTrade => ({
  date: "2026-12-17",
  tradingSymbol: "KOTAKBANK",
  sector: "Bank",
  side: "SELL",
  scenarioNumber: 1,
  entryTimeIst: "11:19",
  entryPrice: 517.95,
  exitTimeIst: "11:34",
  exitPrice: 516.4,
  targetHit: true,
  profit: 1.55,
  profitTarget: 1.55,
  bbMatchType: "crossed",
  exitReason: "target",
  stopLossHit: false,
  ...overrides,
});

describe("deeppro6 day report", () => {
  it("writes every entry and exit time for the date", () => {
    const xml = buildDeeppro6DayReportXml(
      [
        trade({ tradingSymbol: "PNB", side: "BUY", entryTimeIst: "11:34", scenarioNumber: 2, exitTimeIst: null, exitPrice: null, profit: null, exitReason: null }),
        trade(),
      ],
      { date: "2026-12-17", minutes: 5, profitPct: 0.45, stopLossPct: "0.3" },
    );
    expect(xml).toContain("Deeppro6 day");
    expect(xml).toContain("Entry time (IST)");
    expect(xml).toContain("Exit time (IST)");
    expect(xml).toContain("11:19");
    expect(xml).toContain("11:34");
    expect(xml).toContain("KOTAKBANK");
    expect(xml).toContain("PNB");
    expect(xml).toContain("Target");
    expect(xml.indexOf("11:19")).toBeLessThan(xml.indexOf(">PNB<"));
    expect(deeppro6DayReportFilename("2026-12-17")).toBe("deeppro6-2026-12-17.xls");
  });
});
