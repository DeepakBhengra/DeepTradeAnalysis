import { describe, expect, it } from "vitest";

import {
  parseSharedQuantity,
  parseSharedStopLossInput,
  sharedStopLossInputError,
  simulationVariantToSamcoRule,
} from "./sharedTradeSettings";

describe("shared trade settings", () => {
  it("parses quantity and treats blank or zero stop-loss as off", () => {
    expect(parseSharedQuantity("100")).toBe(100);
    expect(parseSharedQuantity("0")).toBeNull();
    expect(parseSharedQuantity("")).toBeNull();
    expect(parseSharedStopLossInput("")).toBeNull();
    expect(parseSharedStopLossInput("0")).toBeNull();
    expect(parseSharedStopLossInput("0.6")).toBe(0.6);
    expect(sharedStopLossInputError("0")).toBeNull();
    expect(sharedStopLossInputError("-1")).toMatch(/Stop-loss/);
  });

  it("maps simulator rules onto Samco rules", () => {
    expect(simulationVariantToSamcoRule("all")).toBe("deepak+deepak2");
    expect(simulationVariantToSamcoRule("deeppro1")).toBe("deeppro1");
    expect(simulationVariantToSamcoRule("deeppro3")).toBeNull();
    expect(simulationVariantToSamcoRule("deeppro4")).toBe("deeppro4");
    expect(simulationVariantToSamcoRule("deeppro5")).toBe("deeppro5");
    expect(simulationVariantToSamcoRule("deeppro6")).toBe("deeppro6");
    expect(simulationVariantToSamcoRule("rulePnb")).toBeNull();
  });
});
