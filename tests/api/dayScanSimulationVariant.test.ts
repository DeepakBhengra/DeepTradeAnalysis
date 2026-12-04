import { describe, expect, it } from "vitest";
import {
  chartIntervalForSimulationVariant,
  dayScanStrategyForVariant,
  lockedTradingSymbolForSimulationVariant,
  parseDayScanSimulationVariant,
  simulationCacheVariant,
  watchlistForSimulationVariant,
} from "../../src/api/dayScanSimulationVariant.js";
import { SECTOR_WATCHLIST } from "../../src/symbols/sectorWatchlist.js";

describe("dayScanSimulationVariant", () => {
  it("defaults unknown values to all", () => {
    expect(parseDayScanSimulationVariant(undefined)).toBe("all");
    expect(parseDayScanSimulationVariant("nope")).toBe("all");
    expect(parseDayScanSimulationVariant("deeppro1")).toBe("deeppro1");
  });

  it("maps rule variants onto simulation strategy ids", () => {
    expect(dayScanStrategyForVariant("deepak")).toBe("deepak");
    expect(dayScanStrategyForVariant("deepak2")).toBe("deepak-2");
    expect(dayScanStrategyForVariant("watchParty")).toBe("deepak-watch-party");
    expect(dayScanStrategyForVariant("deeppro1")).toBe("deeppro1");
  });

  it("locks single-symbol rules and keeps full watchlist for Deeppro1", () => {
    expect(lockedTradingSymbolForSimulationVariant("rulePnb")).toBe("PNB");
    expect(lockedTradingSymbolForSimulationVariant("deeppro1")).toBeNull();
    expect(watchlistForSimulationVariant("deeppro1")).toHaveLength(
      SECTOR_WATCHLIST.length,
    );
    expect(watchlistForSimulationVariant("rulePnb")).toEqual([
      expect.objectContaining({ tradingSymbol: "PNB" }),
    ]);
  });

  it("loads Deeppro3 on 1-minute candles and keeps each window in its own frame", () => {
    expect(chartIntervalForSimulationVariant("deeppro3")).toBe("1m");
    expect(chartIntervalForSimulationVariant("deeppro2")).toBe("5m");
    expect(simulationCacheVariant("deeppro3", 1)).toBe("deeppro3:1");
    expect(simulationCacheVariant("deeppro3", 10)).toBe("deeppro3:10");
    expect(simulationCacheVariant("deeppro3", 99)).toBe("deeppro3:5");
    expect(simulationCacheVariant("deeppro1", 1)).toBe("deeppro1");
  });
});
