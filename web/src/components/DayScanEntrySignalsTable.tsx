import { useState } from "react";

import type { DayScanSimulationSignal } from "../types/backtest";
import {
  formatDayScanStrategy,
  formatMetric,
  formatScenarioLabel,
} from "../utils/backtestFormat";
import { ColumnFilterBar, rowMatchesColumnQuery } from "./ColumnFilterBar";

interface DayScanEntrySignalsTableProps {
  entries: DayScanSimulationSignal[];
  simulatedTimeIst: string | null;
  emptyNote?: string;
}

const ENTRY_COLUMNS = [
  { id: "stock", label: "Stock" },
  { id: "strategy", label: "Strategy" },
  { id: "sector", label: "Sector" },
  { id: "side", label: "Side" },
  { id: "scenarioNumber", label: "Sc#" },
  { id: "scenario", label: "Scenario" },
  { id: "entryTime", label: "Entry IST" },
  { id: "entryPrice", label: "Entry Price" },
  { id: "target", label: "Target" },
  { id: "match", label: "Match" },
] as const;

type EntryColumnId = (typeof ENTRY_COLUMNS)[number]["id"];

function entryColumnValue(entry: DayScanSimulationSignal, columnId: EntryColumnId): string {
  switch (columnId) {
    case "stock":
      return entry.tradingSymbol;
    case "strategy":
      return formatDayScanStrategy(entry.strategy);
    case "sector":
      return entry.sector;
    case "side":
      return entry.side;
    case "scenarioNumber":
      return String(entry.scenarioNumber);
    case "scenario":
      return formatScenarioLabel(entry.scenarioKey);
    case "entryTime":
      return entry.entryTimeIst;
    case "entryPrice":
      return entry.entryPrice.toFixed(2);
    case "target":
      return formatMetric(entry.profitTarget);
    case "match":
      return entry.bbMatchType;
  }
}

export function DayScanEntrySignalsTable({
  entries,
  simulatedTimeIst,
  emptyNote,
}: DayScanEntrySignalsTableProps) {
  const [columnId, setColumnId] = useState<EntryColumnId>("stock");
  const [query, setQuery] = useState("");
  const visible = entries.filter((entry) =>
    rowMatchesColumnQuery(entryColumnValue(entry, columnId), query),
  );

  return (
    <section className="border border-kite-border bg-kite-surface p-3">
      <h2 className="m-0 mb-3 text-xs font-medium uppercase tracking-wide text-kite-muted">
        Entry Signals (BUY / SELL)
      </h2>

      {entries.length > 0 && (
        <ColumnFilterBar
          idPrefix="entry-signal-filter"
          columns={[...ENTRY_COLUMNS]}
          columnId={columnId}
          query={query}
          shown={visible.length}
          total={entries.length}
          onColumnId={(next) => setColumnId(next as EntryColumnId)}
          onQuery={setQuery}
        />
      )}

      {entries.length === 0 ? (
        <p className="m-0 text-xs text-kite-muted">
          No entry signals yet.
          {simulatedTimeIst
            ? ` None through ${simulatedTimeIst} IST.`
            : emptyNote ??
              " On today's date, Start opens the latest candle before now. Earlier dates replay from 09:15 IST."}
        </p>
      ) : visible.length === 0 ? (
        <p className="m-0 text-xs text-kite-muted">No rows match this column filter.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-kite-border text-left text-kite-muted">
                {ENTRY_COLUMNS.map((column) => (
                  <th key={column.id} className="px-2 py-1.5 font-medium">
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((entry, index) => {
                const isNew =
                  simulatedTimeIst != null && entry.entryTimeIst === simulatedTimeIst;

                return (
                  <tr
                    key={`${entry.strategy}-${entry.tradingSymbol}-${entry.entryTimeIst}-${entry.scenarioNumber}-${index}`}
                    className={`border-b border-kite-border/50 ${
                      isNew ? "bg-kite-orange/10" : ""
                    }`}
                  >
                    <td className="px-2 py-1.5 font-medium">{entry.tradingSymbol}</td>
                    <td className="px-2 py-1.5">{formatDayScanStrategy(entry.strategy)}</td>
                    <td className="px-2 py-1.5">{entry.sector}</td>
                    <td
                      className={`px-2 py-1.5 font-medium ${
                        entry.side === "BUY" ? "text-kite-green" : "text-kite-red"
                      }`}
                    >
                      {entry.side}
                    </td>
                    <td className="px-2 py-1.5">{entry.scenarioNumber}</td>
                    <td className="px-2 py-1.5">{formatScenarioLabel(entry.scenarioKey)}</td>
                    <td className="px-2 py-1.5">{entry.entryTimeIst}</td>
                    <td className="px-2 py-1.5 tabular-nums">{entry.entryPrice.toFixed(2)}</td>
                    <td className="px-2 py-1.5 tabular-nums">
                      {formatMetric(entry.profitTarget)}
                    </td>
                    <td className="px-2 py-1.5">{entry.bbMatchType}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
