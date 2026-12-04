import {
  DEEPPRO3_LOOKBACK_OPTIONS,
  deeppro3LookbackLabel,
  type Deeppro3LookbackMinutes,
} from "../utils/deeppro3Lookback";

interface Deeppro3LookbackSelectProps {
  id: string;
  value: Deeppro3LookbackMinutes;
  disabled?: boolean;
  onChange: (minutes: Deeppro3LookbackMinutes) => void;
}

export function Deeppro3LookbackSelect({
  id,
  value,
  disabled = false,
  onChange,
}: Deeppro3LookbackSelectProps) {
  return (
    <label className="flex flex-col gap-1 text-xs text-kite-muted" htmlFor={id}>
      Deeppro3 window
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (next === 1 || next === 5 || next === 10) {
            onChange(next);
          }
        }}
        className="min-w-[140px] rounded-sm border border-kite-border bg-kite-bg px-2 py-1.5 text-xs text-kite-text focus:border-kite-orange focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
      >
        {DEEPPRO3_LOOKBACK_OPTIONS.map((minutes) => (
          <option key={minutes} value={minutes}>
            {deeppro3LookbackLabel(minutes)}
          </option>
        ))}
      </select>
    </label>
  );
}
