import React from 'react';

export interface VoxLogoMarkProps {
  readonly size?: number;
  readonly className?: string;
  readonly inkColor?: string;
  readonly accentColor?: string;
}

/**
 * R3-01 "The Silent V" — VOX brand mark.
 * A solid vinyl disc parted by a V-shaped canyon of negative space (Ma),
 * cradling a suspended resonance pearl.
 */
export const EXACT_SILENT_V_PATH =
  'M29.5 28.9Q34.5 24.5 38 30.5L56.5 67.5Q60 73.5 63.5 67.5L82 30.5Q85.5 24.5 90.5 28.9A45 45 0 1 1 29.5 28.9Z';

export const VoxLogoMark: React.FC<VoxLogoMarkProps> = ({
  size = 18,
  className,
  inkColor = 'currentColor',
  accentColor = 'var(--accent)',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 120 120"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path d={EXACT_SILENT_V_PATH} fill={inkColor} />
    <circle cx="60" cy="38" r="8.2" fill={accentColor} />
  </svg>
);
