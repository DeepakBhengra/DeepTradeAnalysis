import { formatExitType } from "./backtestFormat";

export interface Deeppro6DayReportTrade {
  date: string;
  tradingSymbol: string;
  sector: string;
  side: "BUY" | "SELL";
  scenarioNumber: number;
  entryTimeIst: string;
  entryPrice: number;
  exitTimeIst: string | null;
  exitPrice: number | null;
  targetHit: boolean;
  profit: number | null;
  profitTarget: number;
  bbMatchType: string;
  exitReason?:
    | "target"
    | "deepak2_stop"
    | "breakeven"
    | "flip"
    | "eod"
    | "stop_loss"
    | "manual"
    | "price_filter"
    | null;
  stopLossHit?: boolean;
}

export interface Deeppro6DayReportSettings {
  date: string;
  minutes: number;
  profitPct: number;
  stopLossPct: string;
}

const HEADERS = [
  "Date",
  "Window",
  "Stock",
  "Sector",
  "Side",
  "Entry time (IST)",
  "Entry price",
  "Exit time (IST)",
  "Exit price",
  "Exit type",
  "Match",
  "Target",
  "Profit",
] as const;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function xmlStringCell(value: string): string {
  return `<Cell><Data ss:Type="String">${escapeXml(value)}</Data></Cell>`;
}

function xmlNumberCell(value: number): string {
  return `<Cell><Data ss:Type="Number">${value}</Data></Cell>`;
}

function xmlRow(cells: string[]): string {
  return `<Row>${cells.join("")}</Row>`;
}

function exitType(trade: Deeppro6DayReportTrade): string {
  if (trade.exitTimeIst == null) {
    return "";
  }
  const label = formatExitType({
    exitTimeIst: trade.exitTimeIst,
    targetHit: trade.targetHit,
    exitReason: trade.exitReason ?? null,
    stopLossHit: trade.stopLossHit,
  });
  return label === "—" ? "" : label;
}

function compareTrades(left: Deeppro6DayReportTrade, right: Deeppro6DayReportTrade): number {
  const time = left.entryTimeIst.localeCompare(right.entryTimeIst);
  if (time !== 0) {
    return time;
  }
  const window = left.scenarioNumber - right.scenarioNumber;
  if (window !== 0) {
    return window;
  }
  return left.tradingSymbol.localeCompare(right.tradingSymbol);
}

export function buildDeeppro6DayReportXml(
  trades: Deeppro6DayReportTrade[],
  settings: Deeppro6DayReportSettings,
): string {
  const info: Array<[string, string]> = [
    ["Date", settings.date],
    ["Rule", "Deeppro6"],
    ["Candle", `${settings.minutes} minute`],
    ["Profit %", String(settings.profitPct)],
    ["Stop-loss %", settings.stopLossPct.trim() === "" ? "off" : settings.stopLossPct],
    ["Entries", String(trades.length)],
    [
      "Exits",
      String(trades.filter((trade) => trade.exitTimeIst != null && trade.exitPrice != null).length),
    ],
  ];
  const infoRows = info.map(([label, value]) =>
    xmlRow([xmlStringCell(label), xmlStringCell(value)]),
  );
  const headerRow = xmlRow(HEADERS.map((header) => xmlStringCell(header)));
  const dataRows = [...trades].sort(compareTrades).map((trade) => {
    const type = exitType(trade);
    return xmlRow([
      xmlStringCell(trade.date),
      xmlNumberCell(trade.scenarioNumber),
      xmlStringCell(trade.tradingSymbol),
      xmlStringCell(trade.sector),
      xmlStringCell(trade.side),
      xmlStringCell(trade.entryTimeIst),
      xmlNumberCell(trade.entryPrice),
      xmlStringCell(trade.exitTimeIst ?? ""),
      trade.exitPrice == null ? xmlStringCell("") : xmlNumberCell(trade.exitPrice),
      xmlStringCell(type),
      xmlStringCell(trade.bbMatchType),
      xmlNumberCell(trade.profitTarget),
      trade.profit == null ? xmlStringCell("") : xmlNumberCell(Number(trade.profit.toFixed(2))),
    ]);
  });

  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="Deeppro6 day">
  <Table>
${infoRows.map((row) => `   ${row}`).join("\n")}
   ${xmlRow([xmlStringCell(""), xmlStringCell("")])}
   ${headerRow}
${dataRows.map((row) => `   ${row}`).join("\n")}
  </Table>
 </Worksheet>
</Workbook>
`;
}

export function deeppro6DayReportFilename(date: string): string {
  const safe = date.replace(/[^0-9-]/g, "") || "day";
  return `deeppro6-${safe}.xls`;
}

export function downloadDeeppro6DayReport(options: {
  trades: Deeppro6DayReportTrade[];
  settings: Deeppro6DayReportSettings;
}): void {
  const xml = buildDeeppro6DayReportXml(options.trades, options.settings);
  const blob = new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = deeppro6DayReportFilename(options.settings.date);
  anchor.click();
  URL.revokeObjectURL(url);
}
