import React, { useEffect, useRef } from 'react';
import { syncRangeInputCssVars } from '../../utils/formatters';

interface RangeSliderProps {
  readonly id?: string;
  readonly ariaLabel: string;
  readonly ariaValueText?: string;
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly value: number;
  readonly onChange: (nextValue: number) => void;
  readonly className?: string;
}

/**
 * Native accessible <input type="range"> synced with --attr-min, --attr-max,
 * and --control-value custom properties per Modern Web Guidance.
 */
export const RangeSlider: React.FC<RangeSliderProps> = ({
  id,
  ariaLabel,
  ariaValueText,
  min,
  max,
  step = 0.1,
  value,
  onChange,
  className,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const safeMax = max > min ? max : min + 1;
  const clamped = Math.max(min, Math.min(safeMax, value));

  useEffect(() => {
    syncRangeInputCssVars(inputRef.current, min, safeMax, clamped);
  }, [min, safeMax, clamped]);

  return (
    <input
      ref={inputRef}
      id={id}
      type="range"
      className={className ? `vox-slider ${className}` : 'vox-slider'}
      aria-label={ariaLabel}
      aria-valuetext={ariaValueText}
      min={min}
      max={safeMax}
      step={step}
      value={clamped}
      onChange={(e) => {
        const next = Number.parseFloat(e.currentTarget.value);
        if (Number.isFinite(next)) {
          syncRangeInputCssVars(e.currentTarget, min, safeMax, next);
          onChange(next);
        }
      }}
    />
  );
};
