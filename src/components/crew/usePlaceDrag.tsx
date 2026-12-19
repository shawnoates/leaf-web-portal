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

type Grab = { dx: number; dy: number; w: number; h: number };

const HOLD_MS = 320;
const SLOP_PX = 8;
const EDGE_PX = 90;

export function usePlaceDrag(onDrop: (date: string, place: DragPlace) => void) {
  const [drag, setDrag] = useState<{ place: DragPlace; x: number; y: number; g: Grab } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const live = useRef<{ place: DragPlace; x: number; y: number; g: Grab } | null>(null);
  const overRef = useRef<string | null>(null);
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  // Where the photo was grabbed: the lifted copy keeps the same spot under the finger.
  const grabbed = useRef<HTMLElement | null>(null);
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
    if (grabbed.current) { grabbed.current.style.opacity = ""; grabbed.current = null; }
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
      const box = (e.currentTarget as HTMLElement).querySelector<HTMLElement>("[data-drag-photo]") || (e.currentTarget as HTMLElement);
      const r = box.getBoundingClientRect();
      box.querySelectorAll("img").forEach((img) => { img.draggable = false; });
      const start = () => {
        pending.current = null;
        grabbed.current = box;
        box.style.opacity = "0.3";
        live.current = { place, x, y, g: { dx: x - r.left, dy: y - r.top, w: r.width, h: r.height } };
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
    // The tile is a link around a photo, and a browser drags both on its own (on an
    // iPhone a held photo lifts as the system's drag, which cancels this one and
    // drops nowhere). `draggable` only covers the link; this stops the photo's too.
    onDragStart: (e: React.DragEvent) => e.preventDefault(),
    style: { WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none", WebkitUserDrag: "none" } as CSSProperties,
    draggable: false,
  });

  // The photo itself, lifted out of the row: same size, under the finger where it was held.
  const g = drag?.g;
  const ghost = drag && g ? (
    <div
      aria-hidden
      className="pointer-events-none fixed z-[100] overflow-hidden rounded-[18px] border-2 border-fm-accent bg-fm-card shadow-[0_18px_40px_rgba(0,0,0,0.55)]"
      style={{ left: drag.x - g.dx, top: drag.y - g.dy, width: g.w, height: g.h, transform: "scale(1.06) rotate(-2deg)", transformOrigin: `${g.dx}px ${g.dy}px` }}
    >
      {drag.place.photo
        ? <img src={drag.place.photo} alt="" className="h-full w-full object-cover" /> // eslint-disable-line @next/next/no-img-element
        : <span className="flex h-full w-full items-center justify-center font-fm-serif text-[40px] text-fm-ink-2">{drag.place.name.charAt(0)}</span>}
      <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/80 to-transparent px-2.5 pb-1.5 pt-5 text-[13px] font-semibold text-white">{drag.place.name}</span>
    </div>
  ) : null;

  return { dragging: drag?.place ?? null, over, source, ghost };
}
