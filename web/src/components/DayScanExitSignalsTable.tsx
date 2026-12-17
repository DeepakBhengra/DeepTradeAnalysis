import { useState } from "react";

import type { DayScanSimulationExit } from "../types/backtest";
import {
  formatDayScanStrategy,
  formatExitType,
  formatMetric,
  formatScenarioLabel,
} from "../utils/backtestFormat";
import { ColumnFilterBar, rowMatchesColumnQuery } from "./ColumnFilterBar";

interface DayScanExitSignalsTableProps {
  exits: DayScanSimulationExit[];
  simulatedTimeIst: string | null;
}

const EXIT_COLUMNS = [
  { id: "stock", label: "Stock" },
  { id: "strategy", label: "Strategy" },
  { id: "sector", label: "Sector" },
  { id: "side", label: "Side" },
  { id: "scenario", label: "Scenario" },
  { id: "entryTime", label: "Entry IST" },
  { id: "entryPrice", label: "Entry Price" },
  { id: "exitTime", label: "Exit IST" },
  { id: "exitPrice", label: "Exit Price" },
  { id: "exitType", label: "Exit Type" },
  { id: "profit", label: "Profit" },
] as const;

type ExitColumnId = (typeof EXIT_COLUMNS)[number]["id"];

function exitColumnValue(exit: DayScanSimulationExit, columnId: ExitColumnId): string {
  switch (columnId) {
    case "stock":
      return exit.tradingSymbol;
    case "strategy":
      return formatDayScanStrategy(exit.strategy);
    case "sector":
      return exit.sector;
    case "side":
      return exit.side;
    case "scenario":
      return formatScenarioLabel(exit.scenarioKey);
    case "entryTime":
      return exit.entryTimeIst;
    case "entryPrice":
      return exit.entryPrice.toFixed(2);
    case "exitTime":
      return exit.exitTimeIst;
    case "exitPrice":
      return exit.exitPrice.toFixed(2);
    case "exitType":
      return formatExitType(exit);
    case "profit":
      return formatMetric(exit.profit);
  }
}

export function DayScanExitSignalsTable({
  exits,
  simulatedTimeIst,
}: DayScanExitSignalsTableProps) {
  const [columnId, setColumnId] = useState<ExitColumnId>("stock");
  const [query, setQuery] = useState("");
  const visible = exits.filter((exit) =>
    rowMatchesColumnQuery(exitColumnValue(exit, columnId), query),
  );

  return (
    <section className="border border-kite-border bg-kite-surface p-3">
      <h2 className="m-0 mb-3 text-xs font-medium uppercase tracking-wide text-kite-muted">
        Exit Signals
      </h2>

      {exits.length > 0 && (
        <ColumnFilterBar
          idPrefix="exit-signal-filter"
          columns={[...EXIT_COLUMNS]}
          columnId={columnId}
          query={query}
          shown={visible.length}
          total={exits.length}
          onColumnId={(next) => setColumnId(next as ExitColumnId)}
          onQuery={setQuery}
        />
      )}

      {exits.length === 0 ? (
        <p className="m-0 text-xs text-kite-muted">
          No exits yet. Exits appear when profit targets are hit, Samco stop-loss %
          triggers, or watch-party stop losses fire during replay.
        </p>
      ) : visible.length === 0 ? (
        <p className="m-0 text-xs text-kite-muted">No rows match this column filter.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1150px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-kite-border text-left text-kite-muted">
                {EXIT_COLUMNS.map((column) => (
                  <th key={column.id} className="px-2 py-1.5 font-medium">
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((exit, index) => {
                const isNew =
                  simulatedTimeIst != null && exit.exitTimeIst === simulatedTimeIst;

                return (
                  <tr
                    key={`${exit.strategy}-${exit.tradingSymbol}-${exit.exitTimeIst}-${exit.entryTimeIst}-${index}`}
                    className={`border-b border-kite-border/50 ${
                      isNew ? "bg-kite-orange/10" : ""
                    }`}
                  >
                    <td className="px-2 py-1.5 font-medium">{exit.tradingSymbol}</td>
                    <td className="px-2 py-1.5">{formatDayScanStrategy(exit.strategy)}</td>
                    <td className="px-2 py-1.5">{exit.sector}</td>
                    <td
                      className={`px-2 py-1.5 font-medium ${
                        exit.side === "BUY" ? "text-kite-green" : "text-kite-red"
                      }`}
                    >
                      {exit.side}
                    </td>
                    <td className="px-2 py-1.5">{formatScenarioLabel(exit.scenarioKey)}</td>
                    <td className="px-2 py-1.5">{exit.entryTimeIst}</td>
                    <td className="px-2 py-1.5 tabular-nums">{exit.entryPrice.toFixed(2)}</td>
                    <td className="px-2 py-1.5">{exit.exitTimeIst}</td>
                    <td className="px-2 py-1.5 tabular-nums">{exit.exitPrice.toFixed(2)}</td>
                    <td className="px-2 py-1.5">{formatExitType(exit)}</td>
                    <td className="px-2 py-1.5 tabular-nums">{formatMetric(exit.profit)}</td>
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
