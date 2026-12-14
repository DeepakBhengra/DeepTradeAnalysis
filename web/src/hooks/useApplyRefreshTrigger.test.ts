import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useApplyRefreshTrigger } from "./useApplyRefreshTrigger";

describe("useApplyRefreshTrigger", () => {
  it("does not refresh again when the widget becomes active with the same trigger", () => {
    const onRefresh = vi.fn();
    const { rerender } = renderHook(
      ({ trigger, active }: { trigger: number; active: boolean }) =>
        useApplyRefreshTrigger(trigger, active, onRefresh),
      { initialProps: { trigger: 1, active: true } },
    );

    expect(onRefresh).toHaveBeenCalledTimes(1);

    rerender({ trigger: 1, active: false });
    rerender({ trigger: 1, active: true });
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("refreshes once when a trigger that arrived while inactive becomes visible", () => {
    const onRefresh = vi.fn();
    const { rerender } = renderHook(
      ({ trigger, active }: { trigger: number; active: boolean }) =>
        useApplyRefreshTrigger(trigger, active, onRefresh),
      { initialProps: { trigger: 0, active: false } },
    );

    rerender({ trigger: 1, active: false });
    expect(onRefresh).not.toHaveBeenCalled();

    rerender({ trigger: 1, active: true });
    expect(onRefresh).toHaveBeenCalledTimes(1);

    rerender({ trigger: 1, active: false });
    rerender({ trigger: 1, active: true });
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});
