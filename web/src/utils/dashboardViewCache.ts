import type { DashboardPayload } from "../types/dashboard";

export const DASHBOARD_VIEW_STORAGE_KEY = "stock-dashboard-view-v1";

const TTL_MS = 12 * 60 * 60 * 1000;

interface StoredView {
  symbol: string;
  analysisDate: string | null;
  data: DashboardPayload;
  savedAtMs: number;
}

const memory = new Map<string, StoredView>();

export function dashboardViewKey(
  symbol: string,
  analysisDate: string | null,
): string {
  return `${symbol.trim().toUpperCase()}|${analysisDate ?? "live"}`;
}

function isUsable(
  view: StoredView,
  symbol: string,
  analysisDate: string | null,
  nowMs: number,
): boolean {
  if (view.symbol.trim().toUpperCase() !== symbol.trim().toUpperCase()) {
    return false;
  }
  if ((view.analysisDate ?? null) !== (analysisDate ?? null)) {
    return false;
  }
  if ((view.data.analysisDate ?? null) !== (analysisDate ?? null)) {
    return false;
  }
  if (!Number.isFinite(view.savedAtMs)) {
    return false;
  }
  if (nowMs - view.savedAtMs > TTL_MS || view.savedAtMs > nowMs + 60_000) {
    return false;
  }
  return typeof view.data.symbol === "string" && typeof view.data.candleCount === "number";
}

function readStore(): Record<string, StoredView> {
  if (typeof sessionStorage === "undefined") {
    return {};
  }
  try {
    const raw = sessionStorage.getItem(DASHBOARD_VIEW_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") {
      return {};
    }
    return parsed as Record<string, StoredView>;
  } catch {
    return {};
  }
}

function writeStore(store: Record<string, StoredView>): void {
  if (typeof sessionStorage === "undefined") {
    return;
  }
  try {
    sessionStorage.setItem(DASHBOARD_VIEW_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Quota / private browsing.
  }
}

export function readDashboardView(
  symbol: string,
  analysisDate: string | null,
  nowMs: number = Date.now(),
): DashboardPayload | null {
  const key = dashboardViewKey(symbol, analysisDate);
  const cached = memory.get(key);
  if (cached && isUsable(cached, symbol, analysisDate, nowMs)) {
    return cached.data;
  }
  const stored = readStore()[key];
  if (stored && isUsable(stored, symbol, analysisDate, nowMs)) {
    memory.set(key, stored);
    return stored.data;
  }
  return null;
}

export function writeDashboardView(
  symbol: string,
  analysisDate: string | null,
  data: DashboardPayload,
  nowMs: number = Date.now(),
): void {
  const key = dashboardViewKey(symbol, analysisDate);
  const view: StoredView = {
    symbol,
    analysisDate,
    data,
    savedAtMs: nowMs,
  };
  memory.set(key, view);
  const store = readStore();
  store[key] = view;
  writeStore(store);
}

export function clearDashboardViewMemory(): void {
  memory.clear();
}
