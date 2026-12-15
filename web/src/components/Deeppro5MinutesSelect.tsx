import { DEEPPRO5_MINUTES, type Deeppro5Minutes } from "../utils/deeppro5Minutes";

interface Deeppro5MinutesSelectProps {
  id: string;
  value: Deeppro5Minutes;
  disabled?: boolean;
  onChange: (minutes: Deeppro5Minutes) => void;
}

export function Deeppro5MinutesSelect({
  id,
  value,
  disabled = false,
  onChange,
}: Deeppro5MinutesSelectProps) {
  return (
    <label className="flex flex-col gap-1 text-xs text-kite-muted" htmlFor={id}>
      Candle
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (next === 5 || next === 10 || next === 15) {
            onChange(next);
          }
        }}
        className="rounded-sm border border-kite-border bg-kite-bg px-2 py-1.5 text-sm text-kite-text focus:border-kite-orange focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
      >
        {DEEPPRO5_MINUTES.map((minutes) => (
          <option key={minutes} value={minutes}>
            {minutes} min
          </option>
        ))}
      </select>
    </label>
  );
}
