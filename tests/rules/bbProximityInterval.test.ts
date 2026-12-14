import { describe, expect, it } from "vitest";
import {
  kiteIntervalForBbProximity,
  parseBbProximityMinutes,
} from "../../src/rules/bbProximityInterval.js";

describe("bb proximity interval", () => {
  it("accepts 5, 10, and 15 minutes", () => {
    expect(parseBbProximityMinutes("5")).toBe(5);
    expect(parseBbProximityMinutes("10")).toBe(10);
    expect(parseBbProximityMinutes(15)).toBe(15);
    expect(parseBbProximityMinutes("1")).toBeNull();
    expect(parseBbProximityMinutes("30")).toBeNull();
  });

  it("maps each choice to a Kite historical interval", () => {
    expect(kiteIntervalForBbProximity(5)).toBe("5minute");
    expect(kiteIntervalForBbProximity(10)).toBe("10minute");
    expect(kiteIntervalForBbProximity(15)).toBe("15minute");
  });
});
