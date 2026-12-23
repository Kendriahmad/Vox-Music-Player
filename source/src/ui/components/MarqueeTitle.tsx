import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import styles from './MarqueeTitle.module.css';

interface MarqueeTitleProps {
  readonly text: string;
  readonly className?: string;
  readonly speedPxPerSec?: number;
}

/**
 * Seamlessly loops overflowing song titles horizontally in Focus mode using
 * compositor-only translate3d(-50%). Remains crisp and static whenever the full
 * title already fits inside its container.
 */
export const MarqueeTitle: React.FC<MarqueeTitleProps> = ({
  text,
  className = '',
  speedPxPerSec = 42,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [overflows, setOverflows] = useState(false);
  const [durationSec, setDurationSec] = useState(14);

  const measure = (): void => {
    const vp = viewportRef.current;
    const ms = measureRef.current;
    if (!vp || !ms) return;
    const vpWidth = vp.clientWidth;
    const textWidth = ms.scrollWidth;
    const isOverflow = vpWidth > 0 && textWidth > vpWidth + 4;
    setOverflows(isOverflow);
    if (isOverflow) {
      // Distance traveled per cycle is textWidth + spacer (~72px)
      const cyclePx = textWidth + 72;
      const computedSec = Math.max(8, Math.min(28, cyclePx / Math.max(20, speedPxPerSec)));
      setDurationSec(Number(computedSec.toFixed(2)));
    }
  };

  useLayoutEffect(() => {
    measure();
  }, [text]);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(vp);
    return () => observer.disconnect();
  }, [text]);

  return (
    <h1 className={className} title={text}>
      <div
        ref={viewportRef}
        className={`${styles.viewport} ${overflows ? styles.viewportOverflowing : ''}`}
      >
        <span ref={measureRef} className={styles.measureSpan} aria-hidden="true">
          {text}
        </span>

        {overflows ? (
          <div
            key={text}
            className={`${styles.track} ${styles.trackAnimating}`}
            style={{ '--marquee-dur': `${durationSec}s` } as React.CSSProperties}
          >
            <span className={styles.segment}>
              <span>{text}</span>
              <span className={styles.gap} aria-hidden="true">
                ·
              </span>
            </span>
            <span className={styles.segment} aria-hidden="true">
              <span>{text}</span>
              <span className={styles.gap}>·</span>
            </span>
          </div>
        ) : (
          <span className={styles.staticText}>{text}</span>
        )}
      </div>
    </h1>
  );
};
