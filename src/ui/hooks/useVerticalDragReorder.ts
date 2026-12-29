import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type React from 'react';

export interface UseVerticalDragReorderOptions {
  readonly itemKeys: readonly string[];
  readonly itemLabels: readonly string[];
  readonly enabled: boolean;
  readonly onReorder: (fromIndex: number, toIndex: number) => void;
}

export interface DragHandleProps {
  readonly onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
  readonly onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
  readonly onBlur: () => void;
  readonly 'aria-label': string;
  readonly 'aria-pressed': boolean;
  readonly 'aria-roledescription': string;
}

export interface UseVerticalDragReorderResult {
  readonly containerRef: React.RefObject<HTMLDivElement | null>;
  readonly draggingKey: string | null;
  readonly keyboardGrabbedKey: string | null;
  readonly isReordering: boolean;
  readonly announcement: string;
  readonly registerItem: (key: string, el: HTMLDivElement | null) => void;
  readonly registerHandle: (key: string, el: HTMLButtonElement | null) => void;
  readonly getHandleProps: (index: number, key: string, label: string) => DragHandleProps;
}

interface ActivePointerDrag {
  readonly pointerId: number;
  readonly handleEl: HTMLButtonElement;
  readonly itemEl: HTMLDivElement;
  readonly fromIndex: number;
  readonly fromKey: string;
  readonly fromLabel: string;
  readonly startClientY: number;
  readonly startScrollTop: number;
  readonly rowHeight: number;
  lastClientY: number;
  dropSlot: number;
  rafId: number | null;
  lastFrameTs: number;
}

interface PendingFlip {
  readonly rects: Map<string, number>;
  readonly movedKey: string;
  readonly focusKey?: string;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Pointer- and keyboard-accessible vertical list reordering following Modern Web Guidance:
 * - Dedicated drag handle with pointer capture, single-pointer tracking, and Escape cancel
 * - Layout-midpoint drop targeting with a non-jittery drop marker (no live sibling shifting)
 * - rAF edge auto-scrolling inside scrollable containers
 * - FLIP Web Animations on drop and keyboard moves (respecting prefers-reduced-motion)
 * - Grab–move–drop keyboard mode (Space/Enter, ArrowUp/ArrowDown, Escape) with live announcements
 */
export function useVerticalDragReorder({
  itemKeys,
  itemLabels,
  enabled,
  onReorder,
}: UseVerticalDragReorderOptions): UseVerticalDragReorderResult {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemElsRef = useRef(new Map<string, HTMLDivElement>());
  const handleElsRef = useRef(new Map<string, HTMLButtonElement>());
  const activeDragRef = useRef<ActivePointerDrag | null>(null);
  const pendingFlipRef = useRef<PendingFlip | null>(null);
  const ignoreBlurRef = useRef(false);
  const announceTimerRef = useRef<number | null>(null);
  const kbOriginIndexRef = useRef<number | null>(null);

  const itemKeysRef = useRef(itemKeys);
  itemKeysRef.current = itemKeys;
  const itemLabelsRef = useRef(itemLabels);
  itemLabelsRef.current = itemLabels;
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [keyboardGrabbedKey, setKeyboardGrabbedKey] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const announce = useCallback((message: string, delayMs = 0): void => {
    if (announceTimerRef.current !== null) {
      window.clearTimeout(announceTimerRef.current);
      announceTimerRef.current = null;
    }
    setAnnouncement('');
    announceTimerRef.current = window.setTimeout(() => {
      announceTimerRef.current = null;
      setAnnouncement(message);
    }, Math.max(20, delayMs));
  }, []);

  const registerItem = useCallback((key: string, el: HTMLDivElement | null): void => {
    if (el) {
      itemElsRef.current.set(key, el);
    } else {
      itemElsRef.current.delete(key);
    }
  }, []);

  const registerHandle = useCallback((key: string, el: HTMLButtonElement | null): void => {
    if (el) {
      handleElsRef.current.set(key, el);
    } else {
      handleElsRef.current.delete(key);
    }
  }, []);

  const captureRowRects = useCallback((): Map<string, number> => {
    const rects = new Map<string, number>();
    for (const key of itemKeysRef.current) {
      const el = itemElsRef.current.get(key);
      if (el) {
        rects.set(key, el.getBoundingClientRect().top);
      }
    }
    return rects;
  }, []);

  const clearContainerDropMarker = useCallback((): void => {
    const container = containerRef.current;
    if (!container) return;
    delete container.dataset.drop;
    container.style.removeProperty('--drop-y');
  }, []);

  const updateDragVisuals = useCallback((): void => {
    const drag = activeDragRef.current;
    const container = containerRef.current;
    if (!drag || !container) return;

    const scrollDelta = container.scrollTop - drag.startScrollTop;
    const dy = drag.lastClientY - drag.startClientY + scrollDelta;
    drag.itemEl.style.translate = `0px ${dy}px`;

    const keys = itemKeysRef.current;
    const containerRect = container.getBoundingClientRect();
    const clampedY = Math.max(containerRect.top, Math.min(containerRect.bottom, drag.lastClientY));
    const pointerContentY =
      clampedY - containerRect.top - container.clientTop + container.scrollTop;

    let dropSlot = keys.length;
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (!key) continue;
      const el = itemElsRef.current.get(key);
      if (!el) continue;
      const mid = el.offsetTop + el.offsetHeight / 2;
      if (pointerContentY < mid) {
        dropSlot = i;
        break;
      }
    }

    drag.dropSlot = dropSlot;

    // Skip marker on no-op slots (before or immediately after the dragged item's own slot)
    if (dropSlot === drag.fromIndex || dropSlot === drag.fromIndex + 1) {
      clearContainerDropMarker();
      return;
    }

    let markerY: number | null = null;
    if (dropSlot === 0) {
      const firstKey = keys[0];
      const firstEl = firstKey ? itemElsRef.current.get(firstKey) : undefined;
      if (firstEl) markerY = firstEl.offsetTop;
    } else if (dropSlot >= keys.length) {
      const lastKey = keys[keys.length - 1];
      const lastEl = lastKey ? itemElsRef.current.get(lastKey) : undefined;
      if (lastEl) markerY = lastEl.offsetTop + lastEl.offsetHeight;
    } else {
      const prevKey = keys[dropSlot - 1];
      const nextKey = keys[dropSlot];
      const prevEl = prevKey ? itemElsRef.current.get(prevKey) : undefined;
      const nextEl = nextKey ? itemElsRef.current.get(nextKey) : undefined;
      if (prevEl && nextEl) {
        markerY = (prevEl.offsetTop + prevEl.offsetHeight + nextEl.offsetTop) / 2;
      } else if (nextEl) {
        markerY = nextEl.offsetTop;
      }
    }

    if (markerY !== null) {
      container.dataset.drop = 'true';
      container.style.setProperty('--drop-y', `${Math.round(markerY)}px`);
    } else {
      clearContainerDropMarker();
    }
  }, [clearContainerDropMarker]);

  const finishPointerDrag = useCallback(
    (commit: boolean, cancelled = false): void => {
      const drag = activeDragRef.current;
      if (!drag) return;
      activeDragRef.current = null;

      if (drag.rafId !== null) {
        window.cancelAnimationFrame(drag.rafId);
      }

      delete document.documentElement.dataset.voxDragging;
      clearContainerDropMarker();

      try {
        if (drag.handleEl.hasPointerCapture(drag.pointerId)) {
          drag.handleEl.releasePointerCapture(drag.pointerId);
        }
      } catch {
        // Ignore release errors when pointer was already lost
      }

      const beforeRects = captureRowRects();
      const releasedTop = drag.itemEl.getBoundingClientRect().top;

      drag.itemEl.style.translate = '';
      setDraggingKey(null);

      const targetIndex =
        drag.dropSlot > drag.fromIndex ? drag.dropSlot - 1 : drag.dropSlot;

      if (commit && targetIndex !== drag.fromIndex) {
        pendingFlipRef.current = {
          rects: beforeRects,
          movedKey: drag.fromKey,
        };
        onReorderRef.current(drag.fromIndex, targetIndex);
        announce(
          `Moved ${drag.fromLabel} to position ${targetIndex + 1} of ${itemKeysRef.current.length}`
        );
        return;
      }

      // Snap/return animation back to resting slot when dropped in place or cancelled
      if (cancelled) {
        drag.itemEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        announce(`Reordering ${drag.fromLabel} cancelled`);
      }

      if (!prefersReducedMotion()) {
        const restingTop = drag.itemEl.getBoundingClientRect().top;
        const deltaY = releasedTop - restingTop;
        if (Math.abs(deltaY) > 1) {
          drag.itemEl.animate(
            [{ translate: `0px ${deltaY}px` }, { translate: '0px 0px' }],
            {
              duration: 180,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            }
          );
        }
      }
    },
    [announce, captureRowRects, clearContainerDropMarker]
  );

  // Run FLIP animations and focus restoration immediately after reordered DOM paints
  useLayoutEffect(() => {
    const pending = pendingFlipRef.current;
    if (!pending) return;
    pendingFlipRef.current = null;

    const movedEl = itemElsRef.current.get(pending.movedKey);
    if (movedEl) {
      movedEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    if (pending.focusKey) {
      const handle = handleElsRef.current.get(pending.focusKey);
      if (handle) {
        handle.focus({ preventScroll: true });
      }
      ignoreBlurRef.current = false;
    }

    if (prefersReducedMotion()) return;

    for (const key of itemKeys) {
      const el = itemElsRef.current.get(key);
      const prevTop = pending.rects.get(key);
      if (!el || prevTop === undefined) continue;
      for (const anim of el.getAnimations()) {
        anim.finish();
      }
      const nextTop = el.getBoundingClientRect().top;
      const deltaY = prevTop - nextTop;
      if (Math.abs(deltaY) > 1) {
        el.animate([{ translate: `0px ${deltaY}px` }, { translate: '0px 0px' }], {
          duration: 200,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        });
      }
    }
  }, [itemKeys]);

  // Global pointer & Escape listeners while a pointer drag is active
  useEffect(() => {
    if (!draggingKey) return;

    const onPointerMove = (e: PointerEvent): void => {
      const drag = activeDragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      drag.lastClientY = e.clientY;
      updateDragVisuals();
    };

    const onPointerUp = (e: PointerEvent): void => {
      const drag = activeDragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      drag.lastClientY = e.clientY;
      updateDragVisuals();
      finishPointerDrag(true, false);
    };

    const onPointerCancel = (e: PointerEvent): void => {
      const drag = activeDragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      finishPointerDrag(false, true);
    };

    const onLostCapture = (e: PointerEvent): void => {
      const drag = activeDragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      finishPointerDrag(false, true);
    };

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && activeDragRef.current) {
        e.preventDefault();
        e.stopPropagation();
        finishPointerDrag(false, true);
      }
    };

    const handleEl = activeDragRef.current?.handleEl;
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerCancel);
    handleEl?.addEventListener('lostpointercapture', onLostCapture);
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointercancel', onPointerCancel);
      handleEl?.removeEventListener('lostpointercapture', onLostCapture);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [draggingKey, finishPointerDrag, updateDragVisuals]);

  // Cancel active drag cleanly if disabled or unmounted
  useEffect(() => {
    if (!enabled) {
      if (activeDragRef.current) {
        finishPointerDrag(false, false);
      }
      setKeyboardGrabbedKey(null);
      kbOriginIndexRef.current = null;
    }
  }, [enabled, finishPointerDrag]);

  useEffect(() => {
    return () => {
      if (activeDragRef.current) {
        if (activeDragRef.current.rafId !== null) {
          window.cancelAnimationFrame(activeDragRef.current.rafId);
        }
        delete document.documentElement.dataset.voxDragging;
        activeDragRef.current = null;
      }
      if (announceTimerRef.current !== null) {
        window.clearTimeout(announceTimerRef.current);
      }
    };
  }, []);

  const startAutoScrollLoop = useCallback((): void => {
    const tick = (now: number): void => {
      const drag = activeDragRef.current;
      const container = containerRef.current;
      if (!drag || !container) return;

      const dtSec = Math.min(0.05, Math.max(0, (now - drag.lastFrameTs) / 1000));
      drag.lastFrameTs = now;

      if (container.scrollHeight > container.clientHeight) {
        const rect = container.getBoundingClientRect();
        const edgeZone = Math.min(Math.max(drag.rowHeight, 44), container.clientHeight / 3);
        const topPen = rect.top + edgeZone - drag.lastClientY;
        const bottomPen = drag.lastClientY - (rect.bottom - edgeZone);

        let velocity = 0;
        if (topPen > 0) {
          velocity = -Math.min(680, (topPen / edgeZone) * 340 + 60);
        } else if (bottomPen > 0) {
          velocity = Math.min(680, (bottomPen / edgeZone) * 340 + 60);
        }

        if (velocity !== 0) {
          const prevScrollTop = container.scrollTop;
          container.scrollTop += velocity * dtSec;
          if (container.scrollTop !== prevScrollTop) {
            updateDragVisuals();
          }
        }
      }

      drag.rafId = window.requestAnimationFrame(tick);
    };

    const drag = activeDragRef.current;
    if (drag) {
      drag.lastFrameTs = performance.now();
      drag.rafId = window.requestAnimationFrame(tick);
    }
  }, [updateDragVisuals]);

  const getHandleProps = useCallback(
    (index: number, key: string, label: string): DragHandleProps => {
      const isKbGrabbed = keyboardGrabbedKey === key;

      return {
        'aria-label': `Reorder ${label} (position ${index + 1} of ${itemKeys.length})`,
        'aria-pressed': isKbGrabbed,
        'aria-roledescription': 'sortable handle',
        onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
          if (!enabled || itemKeysRef.current.length < 2) return;
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          if (activeDragRef.current) return;

          const itemEl = itemElsRef.current.get(key);
          const container = containerRef.current;
          if (!itemEl || !container) return;

          e.preventDefault();
          e.stopPropagation();

          // End keyboard grab if switching to pointer drag
          if (keyboardGrabbedKey !== null) {
            setKeyboardGrabbedKey(null);
            kbOriginIndexRef.current = null;
          }

          for (const anim of itemEl.getAnimations()) {
            anim.finish();
          }

          const handleEl = e.currentTarget;
          try {
            handleEl.setPointerCapture(e.pointerId);
          } catch {
            // Ignore capture errors on synthetic events
          }

          document.documentElement.dataset.voxDragging = 'true';

          activeDragRef.current = {
            pointerId: e.pointerId,
            handleEl,
            itemEl,
            fromIndex: index,
            fromKey: key,
            fromLabel: label,
            startClientY: e.clientY,
            lastClientY: e.clientY,
            startScrollTop: container.scrollTop,
            rowHeight: itemEl.offsetHeight || 48,
            dropSlot: index,
            rafId: null,
            lastFrameTs: performance.now(),
          };

          setDraggingKey(key);
          updateDragVisuals();
          startAutoScrollLoop();
        },
        onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => {
          if (!enabled || itemKeysRef.current.length < 2) return;

          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            if (isKbGrabbed) {
              setKeyboardGrabbedKey(null);
              kbOriginIndexRef.current = null;
              announce(
                `Dropped ${label} at position ${index + 1} of ${itemKeysRef.current.length}`
              );
            } else {
              kbOriginIndexRef.current = index;
              setKeyboardGrabbedKey(key);
              announce(
                `Grabbed ${label}, position ${index + 1} of ${itemKeysRef.current.length}. Use up and down arrows to move, Space or Enter to drop, Escape to cancel.`
              );
            }
            return;
          }

          if (!isKbGrabbed) return;

          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            const delta = e.key === 'ArrowUp' ? -1 : 1;
            const nextIndex = index + delta;
            if (nextIndex < 0 || nextIndex >= itemKeysRef.current.length) return;

            const rects = captureRowRects();
            ignoreBlurRef.current = true;
            pendingFlipRef.current = {
              rects,
              movedKey: key,
              focusKey: key,
            };
            onReorderRef.current(index, nextIndex);
            announce(
              `Moved ${label} to position ${nextIndex + 1} of ${itemKeysRef.current.length}`,
              120
            );
            return;
          }

          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            const origin = kbOriginIndexRef.current;
            setKeyboardGrabbedKey(null);
            kbOriginIndexRef.current = null;
            if (origin !== null && origin !== index) {
              const rects = captureRowRects();
              ignoreBlurRef.current = true;
              pendingFlipRef.current = {
                rects,
                movedKey: key,
                focusKey: key,
              };
              onReorderRef.current(index, origin);
            }
            announce(`Reordering ${label} cancelled`, 120);
          }
        },
        onBlur: () => {
          if (ignoreBlurRef.current) return;
          if (keyboardGrabbedKey === key) {
            setKeyboardGrabbedKey(null);
            kbOriginIndexRef.current = null;
          }
        },
      };
    },
    [
      announce,
      captureRowRects,
      enabled,
      itemKeys.length,
      keyboardGrabbedKey,
      startAutoScrollLoop,
      updateDragVisuals,
    ]
  );

  return {
    containerRef,
    draggingKey,
    keyboardGrabbedKey,
    isReordering: draggingKey !== null || keyboardGrabbedKey !== null,
    announcement,
    registerItem,
    registerHandle,
    getHandleProps,
  };
}
