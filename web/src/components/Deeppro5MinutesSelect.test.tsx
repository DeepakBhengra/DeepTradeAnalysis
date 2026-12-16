import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DayScanRunControls } from "./DayScanRunControls";

describe("Deeppro5 candle select", () => {
  it("offers 5, 10, and 15 minutes only for Deeppro5", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <DayScanRunControls
        date="2026-12-15"
        onDateChange={() => undefined}
        loading={false}
        onRun={() => undefined}
        onStop={() => undefined}
        description="Deeppro5"
        ruleVariant="deeppro5"
        onRuleVariantChange={() => undefined}
        deeppro5Minutes={5}
        onDeeppro5MinutesChange={onChange}
      />,
    );

    const select = screen.getByLabelText("Candle");
    expect(select).toHaveValue("5");
    expect(screen.getByRole("option", { name: "5 min" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "10 min" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "15 min" })).toBeTruthy();

    fireEvent.change(select, { target: { value: "10" } });
    expect(onChange).toHaveBeenCalledWith(10);
    expect(screen.queryByLabelText("Stop-loss %")).toBeNull();

    const onStopLoss = vi.fn();
    rerender(
      <DayScanRunControls
        date="2026-12-15"
        onDateChange={() => undefined}
        loading={false}
        onRun={() => undefined}
        onStop={() => undefined}
        description="Deeppro5"
        ruleVariant="deeppro5"
        onRuleVariantChange={() => undefined}
        deeppro5Minutes={10}
        onDeeppro5MinutesChange={onChange}
        stopLossPctInput=""
        onStopLossPctChange={onStopLoss}
      />,
    );
    fireEvent.change(screen.getByLabelText("Stop-loss %"), {
      target: { value: "0.4" },
    });
    expect(onStopLoss).toHaveBeenCalledWith("0.4");

    rerender(
      <DayScanRunControls
        date="2026-12-15"
        onDateChange={() => undefined}
        loading={false}
        onRun={() => undefined}
        onStop={() => undefined}
        description="Deeppro4"
        ruleVariant="deeppro4"
        onRuleVariantChange={() => undefined}
        deeppro5Minutes={5}
        onDeeppro5MinutesChange={onChange}
      />,
    );
    expect(screen.queryByLabelText("Candle")).toBeNull();

    rerender(
      <DayScanRunControls
        date="2026-12-15"
        onDateChange={() => undefined}
        loading={false}
        onRun={() => undefined}
        onStop={() => undefined}
        description="Deeppro6"
        ruleVariant="deeppro6"
        onRuleVariantChange={() => undefined}
        deeppro5Minutes={15}
        onDeeppro5MinutesChange={onChange}
        stopLossPctInput=""
        onStopLossPctChange={onStopLoss}
      />,
    );
    expect(screen.getByLabelText("Candle")).toHaveValue("15");
    expect(screen.getByLabelText("Stop-loss %")).toBeTruthy();
  });
});
