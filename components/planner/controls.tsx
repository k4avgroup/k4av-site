'use client';
// The form controls of the planners' side panel: both the room planner and the event planner use them.
import { useId, useState, type ReactNode } from 'react';
import { fromUnit, toUnit, type Unit } from '@/lib/planner/model';

export type Option<T> = { value: T; label: string };

export function Seg<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Option<T>[];
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="planner-field">
      <legend>{label}</legend>
      <div className="planner-seg" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function Check({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}) {
  return (
    <label className="planner-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
    </label>
  );
}

// A length in the chosen unit. The text is kept as typed until the field loses focus.
export function Length({
  label,
  metres,
  unit,
  onChange,
}: {
  label: string;
  metres: number;
  unit: Unit;
  onChange: (m: number) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const shown = String(Math.round(toUnit(metres, unit) * 10) / 10);
  const commit = () => {
    if (draft !== null) {
      const n = parseFloat(draft.replace(',', '.'));
      if (Number.isFinite(n)) onChange(fromUnit(n, unit));
      setDraft(null);
    }
  };
  const bump = (dir: number) => onChange(metres + dir * (unit === 'ft' ? 1 / 3.28084 : 0.5));
  return (
    <div className="planner-field">
      <label htmlFor={id}>
        {label} <span className="planner-unit">({unit})</span>
      </label>
      <div className="planner-num">
        <button type="button" aria-label={`Decrease ${label}`} onClick={() => bump(-1)}>
          −
        </button>
        <input
          id={id}
          inputMode="decimal"
          value={draft ?? shown}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
        />
        <button type="button" aria-label={`Increase ${label}`} onClick={() => bump(1)}>
          +
        </button>
      </div>
    </div>
  );
}

export function Count({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="planner-field">
      <span className="planner-label">{label}</span>
      <div className="planner-num">
        <button
          type="button"
          aria-label={`Fewer ${label.toLowerCase()}`}
          onClick={() => onChange(Math.max(min, value - 1))}
        >
          −
        </button>
        <output aria-live="polite">{value}</output>
        <button
          type="button"
          aria-label={`More ${label.toLowerCase()}`}
          onClick={() => onChange(Math.min(max, value + 1))}
        >
          +
        </button>
      </div>
    </div>
  );
}

// The less common choices of a step stay folded away, so the first look is short. Nothing is removed: they are all here.
export function More({ children, label = 'More options' }: { children: ReactNode; label?: string }) {
  return (
    <details className="planner-more">
      <summary>{label}</summary>
      <div>{children}</div>
    </details>
  );
}
