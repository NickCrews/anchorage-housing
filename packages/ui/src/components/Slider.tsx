import { useId, type FC } from 'react';

/** A number to choose in a range, with its value beside its name. */
export const Slider: FC<{ label: string; value: number; min?: number; max: number; unit?: string; onChange: (n: number) => void }> = ({ label, value, min = 1, max, unit = '', onChange }) => {
  const id = useId();
  return (
    <div>
      <div className="flex justify-between gap-2">
        <label htmlFor={id}>{label}</label>
        <span className="font-medium tabular-nums">
          {value}
          {unit}
        </span>
      </div>
      <input id={id} type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="accent-primary mt-1 block w-full" />
    </div>
  );
};
