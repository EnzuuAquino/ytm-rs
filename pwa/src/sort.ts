import { useRef, useState, type PointerEvent } from "react";

/** Dragging the rows of a list of `n` by a handle: the queue's, and an own playlist's. */
export function useDragSort(n: number, onMove: (from: number, to: number) => void) {
  const [drag, setDrag] = useState<{ from: number; dy: number; h: number } | null>(null);
  const start = useRef(0);
  const target = drag ? Math.min(n - 1, Math.max(0, drag.from + Math.round(drag.dy / drag.h))) : -1;

  /** What the row's handle button takes. */
  const handle = (i: number) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      start.current = e.clientY;
      const row = e.currentTarget.closest("li");
      setDrag({ from: i, dy: 0, h: row?.getBoundingClientRect().height || 62 });
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      if (drag) setDrag({ ...drag, dy: e.clientY - start.current });
    },
    onPointerUp: () => {
      if (drag && target !== drag.from) onMove(drag.from, target);
      setDrag(null);
    },
    onPointerCancel: () => setDrag(null),
  });

  /** How far row `i` is shown from its place meanwhile. */
  const shift = (i: number) => {
    if (!drag) return undefined;
    if (i === drag.from) return `translateY(${drag.dy}px)`;
    if (drag.from < i && i <= target) return `translateY(${-drag.h}px)`;
    if (target <= i && i < drag.from) return `translateY(${drag.h}px)`;
    return undefined;
  };

  return { dragging: drag?.from ?? null, handle, shift };
}
