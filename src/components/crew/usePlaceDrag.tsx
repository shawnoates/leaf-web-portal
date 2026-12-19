"use client";

/*
 * Drag a place from the book onto an open week in Up next (the organizer).
 * Hold a tile for a moment (so a swipe still scrolls the row), then drag: a
 * ghost of the place follows the finger, the page scrolls when it nears the
 * top or bottom, the Up next row scrolls when it nears its sides, and the
 * open weeks light up. Let go on one to make it that week's place.
 *
 * Drop targets are any element with `data-week-drop="<date>"`; the row they
 * sit in is marked `data-week-drop-row`.
 */

import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";

export type DragPlace = { spotId: string; name: string; photo: string | null };

const HOLD_MS = 320;
const SLOP_PX = 8;
const EDGE_PX = 90;

export function usePlaceDrag(onDrop: (date: string, place: DragPlace) => void) {
  const [drag, setDrag] = useState<{ place: DragPlace; x: number; y: number } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const live = useRef<{ place: DragPlace; x: number; y: number } | null>(null);
  const overRef = useRef<string | null>(null);
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const dropRef = useRef(onDrop);
  useEffect(() => { dropRef.current = onDrop; }, [onDrop]);

  const hit = useCallback((x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-week-drop]");
    const next = el?.dataset.weekDrop || null;
    if (next !== overRef.current) { overRef.current = next; setOver(next); }
  }, []);

  const end = useCallback((dropped: boolean) => {
    if (pending.current) { clearTimeout(pending.current.timer); pending.current = null; }
    const d = live.current;
    const date = overRef.current;
    live.current = null;
    overRef.current = null;
    setDrag(null);
    setOver(null);
    if (!d) return;
    // The tile is a link: the click after letting go mustn't open it.
    const swallow = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); };
    window.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 400);
    if (dropped && date) dropRef.current(date, d.place);
  }, []);

  // While dragging: follow the finger, keep the page from scrolling under it, scroll at the edges.
  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      if (!live.current) return;
      live.current = { ...live.current, x: e.clientX, y: e.clientY };
      setDrag(live.current);
      hit(e.clientX, e.clientY);
    };
    const stopScroll = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") end(false); };
    let raf = 0;
    const tick = () => {
      const d = live.current;
      if (d) {
        const h = window.innerHeight;
        if (d.y < EDGE_PX) window.scrollBy(0, -Math.ceil((EDGE_PX - d.y) / 6));
        else if (d.y > h - EDGE_PX) window.scrollBy(0, Math.ceil((d.y - (h - EDGE_PX)) / 6));
        const row = document.querySelector<HTMLElement>("[data-week-drop-row] ul");
        const r = row?.getBoundingClientRect();
        if (row && r && d.y >= r.top && d.y <= r.bottom) {
          if (d.x < r.left + 44) row.scrollLeft -= 9;
          else if (d.x > r.right - 44) row.scrollLeft += 9;
        }
        hit(d.x, d.y);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key);
    document.addEventListener("touchmove", stopScroll, { passive: false });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key);
      document.removeEventListener("touchmove", stopScroll);
    };
  }, [drag !== null, end, hit]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Props for a book tile: hold, then drag. */
  const source = (place: DragPlace) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.button !== 0 || live.current) return;
      const x = e.clientX, y = e.clientY;
      const start = () => {
        pending.current = null;
        live.current = { place, x, y };
        setDrag(live.current);
        navigator.vibrate?.(10);
        // Up next is above the book: bring an open week into view if none is.
        const targets = [...document.querySelectorAll<HTMLElement>("[data-week-drop]")];
        const seen = targets.some((t) => { const r = t.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; });
        if (!seen) document.querySelector("[data-week-drop-row] ul")?.scrollIntoView({ behavior: "smooth", block: "center" });
      };
      pending.current = { timer: setTimeout(start, HOLD_MS), x, y };
      const early = (ev: PointerEvent) => {
        const p = pending.current;
        if (p && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) > SLOP_PX) { clearTimeout(p.timer); pending.current = null; }
        if (!pending.current) off();
      };
      const lift = () => { if (pending.current) { clearTimeout(pending.current.timer); pending.current = null; } off(); };
      const off = () => {
        window.removeEventListener("pointermove", early);
        window.removeEventListener("pointerup", lift);
        window.removeEventListener("pointercancel", lift);
      };
      window.addEventListener("pointermove", early);
      window.addEventListener("pointerup", lift);
      window.addEventListener("pointercancel", lift);
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    style: { WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none" } as CSSProperties,
    draggable: false,
  });

  const ghost = drag ? (
    <div
      aria-hidden
      className="pointer-events-none fixed z-[100] flex items-center gap-2 rounded-full border border-fm-accent bg-fm-card py-1.5 pl-1.5 pr-3.5 shadow-2xl"
      style={{ left: drag.x, top: drag.y, transform: "translate(-50%, -130%)" }}
    >
      {drag.place.photo
        ? <img src={drag.place.photo} alt="" className="h-8 w-8 rounded-full object-cover" /> // eslint-disable-line @next/next/no-img-element
        : <span className="flex h-8 w-8 items-center justify-center rounded-full bg-fm-surface font-fm-serif text-[18px]">{drag.place.name.charAt(0)}</span>}
      <span className="max-w-[180px] truncate text-[14px] font-semibold text-fm-ink">{drag.place.name}</span>
    </div>
  ) : null;

  return { dragging: drag?.place ?? null, over, source, ghost };
}
