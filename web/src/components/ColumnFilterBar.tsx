export interface ColumnFilterChoice {
  id: string;
  label: string;
}

interface ColumnFilterBarProps {
  idPrefix: string;
  columns: ColumnFilterChoice[];
  columnId: string;
  query: string;
  shown: number;
  total: number;
  onColumnId: (columnId: string) => void;
  onQuery: (query: string) => void;
}

export function rowMatchesColumnQuery(value: string, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return true;
  }
  return value.toLowerCase().includes(needle);
}

export function ColumnFilterBar({
  idPrefix,
  columns,
  columnId,
  query,
  shown,
  total,
  onColumnId,
  onQuery,
}: ColumnFilterBarProps) {
  const active = query.trim().length > 0;
  const fieldId = `${idPrefix}-column`;
  const queryId = `${idPrefix}-query`;
  return (
    <div className="mb-3 flex flex-wrap items-end gap-2">
      <label className="flex flex-col gap-1 text-[11px] text-kite-muted" htmlFor={fieldId}>
        Filter column
        <select
          id={fieldId}
          value={columnId}
          onChange={(event) => onColumnId(event.target.value)}
          className="rounded-sm border border-kite-border bg-kite-bg px-2 py-1 text-xs text-kite-text"
        >
          {columns.map((column) => (
            <option key={column.id} value={column.id}>
              {column.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-[11px] text-kite-muted" htmlFor={queryId}>
        Contains
        <input
          id={queryId}
          type="text"
          value={query}
          placeholder="Type to filter"
          onChange={(event) => onQuery(event.target.value)}
          className="w-40 rounded-sm border border-kite-border bg-kite-bg px-2 py-1 text-xs text-kite-text"
        />
      </label>
      {active && (
        <button
          type="button"
          onClick={() => onQuery("")}
          className="cursor-pointer rounded-sm border border-kite-border bg-kite-bg px-2 py-1 text-[11px] text-kite-text"
        >
          Clear
        </button>
      )}
      <p className="m-0 pb-1 text-[11px] text-kite-muted">
        {active ? `Showing ${shown} of ${total}` : `${total} row${total === 1 ? "" : "s"}`}
      </p>
    </div>
  );
}
