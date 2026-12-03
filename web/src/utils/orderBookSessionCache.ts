import type { OrderBookRecordingSample, OrderBookSnapshot } from "../types/orderBook";
import type { OrderBookTouchReportState } from "./orderBookTouchReport";
import { EMPTY_ORDER_BOOK_TOUCH_REPORT } from "./orderBookTouchReport";

export interface OrderBookSessionCache {
  snapshot: OrderBookSnapshot | null;
  liveSamples: OrderBookRecordingSample[];
  fiveMinSamples: OrderBookRecordingSample[];
  touchState: OrderBookTouchReportState;
  savedAtMs: number;
}

const memory = new Map<string, OrderBookSessionCache>();
const STORAGE_PREFIX = "order-book-session:";
const SESSION_TTL_MS = 2 * 60 * 60_000;

function normalizeSymbol(symbol: string): string {
  return symbol.trim().toUpperCase();
}

function emptyCache(): OrderBookSessionCache {
  return {
    snapshot: null,
    liveSamples: [],
    fiveMinSamples: [],
    touchState: EMPTY_ORDER_BOOK_TOUCH_REPORT,
    savedAtMs: 0,
  };
}

function storageKey(symbol: string): string {
  return `${STORAGE_PREFIX}${normalizeSymbol(symbol)}`;
}

function isFresh(cache: OrderBookSessionCache, nowMs: number): boolean {
  return cache.savedAtMs > 0 && nowMs - cache.savedAtMs <= SESSION_TTL_MS;
}

function readSessionStorage(symbol: string): OrderBookSessionCache | null {
  if (typeof sessionStorage === "undefined") {
    return null;
  }
  try {
    const raw = sessionStorage.getItem(storageKey(symbol));
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as OrderBookSessionCache;
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    return {
      snapshot: parsed.snapshot ?? null,
      liveSamples: Array.isArray(parsed.liveSamples) ? parsed.liveSamples : [],
      fiveMinSamples: Array.isArray(parsed.fiveMinSamples) ? parsed.fiveMinSamples : [],
      touchState: parsed.touchState ?? EMPTY_ORDER_BOOK_TOUCH_REPORT,
      savedAtMs: typeof parsed.savedAtMs === "number" ? parsed.savedAtMs : 0,
    };
  } catch {
    return null;
  }
}

function writeSessionStorage(symbol: string, cache: OrderBookSessionCache): void {
  if (typeof sessionStorage === "undefined") {
    return;
  }
  try {
    sessionStorage.setItem(storageKey(symbol), JSON.stringify(cache));
  } catch {
    // Quota / private browsing.
  }
}

export function samplesBelongToSymbol(
  samples: OrderBookRecordingSample[],
  symbol: string | null,
): boolean {
  if (!symbol || samples.length === 0) {
    return true;
  }
  const needle = normalizeSymbol(symbol);
  const snapSymbol = samples[0]?.snapshot.symbol?.toUpperCase() ?? "";
  return snapSymbol.includes(needle);
}

export function snapshotBelongsToSymbol(
  snapshot: OrderBookSnapshot | null,
  symbol: string | null,
): boolean {
  if (!symbol || !snapshot) {
    return true;
  }
  return snapshot.symbol.toUpperCase().includes(normalizeSymbol(symbol));
}

export function loadOrderBookSession(
  symbol: string | null,
  nowMs: number = Date.now(),
): OrderBookSessionCache {
  if (!symbol) {
    return emptyCache();
  }
  const key = normalizeSymbol(symbol);
  const mem = memory.get(key);
  if (mem && isFresh(mem, nowMs)) {
    return mem;
  }
  const stored = readSessionStorage(symbol);
  if (stored && isFresh(stored, nowMs)) {
    memory.set(key, stored);
    return stored;
  }
  return emptyCache();
}

export function patchOrderBookSession(
  symbol: string | null,
  patch: Partial<OrderBookSessionCache>,
  nowMs: number = Date.now(),
): void {
  if (!symbol) {
    return;
  }
  const key = normalizeSymbol(symbol);
  const prev = loadOrderBookSession(symbol, nowMs);
  const next: OrderBookSessionCache = {
    ...prev,
    ...patch,
    savedAtMs: nowMs,
  };
  memory.set(key, next);
  writeSessionStorage(symbol, next);
}

export function clearOrderBookSessionMemory(): void {
  memory.clear();
}
