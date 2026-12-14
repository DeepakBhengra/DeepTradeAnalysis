import { useEffect, useRef } from "react";

/**
 * Runs `onRefresh` once per `refreshTrigger` value, and only while the widget
 * is active. Coming back to the widget does not run it again.
 */
export function useApplyRefreshTrigger(
  refreshTrigger: number,
  isActive: boolean,
  onRefresh: () => void,
): void {
  const appliedRef = useRef(0);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  useEffect(() => {
    if (!isActive || refreshTrigger <= 0) {
      return;
    }
    if (appliedRef.current === refreshTrigger) {
      return;
    }
    appliedRef.current = refreshTrigger;
    onRefreshRef.current();
  }, [refreshTrigger, isActive]);
}
