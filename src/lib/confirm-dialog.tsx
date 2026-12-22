"use client";

/*
 * `await confirmDialog("Start over?")` in place of window.confirm, which the
 * app's web views answer with a silent false (no dialog, nothing happens).
 * Draws its own small dialog on top of the page and resolves true for the
 * yes button, false for the other one, Escape, or a tap outside.
 * `await alertDialog("Couldn't save.")` is the same with only an OK button,
 * in place of window.alert (which those web views drop too).
 */

import { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";

type Options = { yes?: string; no?: string | null; danger?: boolean };

export async function alertDialog(message: string, { ok = "OK" }: { ok?: string } = {}): Promise<void> {
  await confirmDialog(message, { yes: ok, no: null });
}

export function confirmDialog(message: string, { yes = "OK", no = "Cancel", danger = false }: Options = {}): Promise<boolean> {
  if (typeof document === "undefined") return Promise.resolve(false);
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    let settled = false;
    const done = (answer: boolean) => {
      if (settled) return;
      settled = true;
      resolve(answer);
      // Not while React is still handling this click.
      setTimeout(() => { root.unmount(); host.remove(); }, 0);
    };
    root.render(<ConfirmDialog message={message} yes={yes} no={no} danger={danger} onDone={done} />);
  });
}

function ConfirmDialog({ message, yes, no, danger, onDone }: { message: string; yes: string; no: string | null; danger: boolean; onDone: (answer: boolean) => void }) {
  const yesRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    yesRef.current?.focus();
    // First in line, and it stops here: a modal under this one closes on Escape too.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      onDone(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onDone]);
  const button = { height: 44, borderRadius: 999, padding: "0 18px", fontSize: 15, fontWeight: 600, border: "none", cursor: "pointer", fontFamily: "inherit" } as const;
  return (
    <div
      onClick={() => onDone(false)}
      style={{ position: "fixed", inset: 0, zIndex: 2147483000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, background: "rgba(0,0,0,0.5)" }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={message}
        onClick={(e) => e.stopPropagation()}
        style={{ width: "100%", maxWidth: 360, borderRadius: 20, background: "#fff", color: "#111", padding: 20, boxShadow: "0 12px 40px rgba(0,0,0,0.25)", fontFamily: "inherit" }}
      >
        <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45, whiteSpace: "pre-line" }}>{message}</p>
        <div style={{ display: "flex", justifyContent: "flex-end", flexWrap: "wrap", gap: 8, marginTop: 18 }}>
          {no !== null && <button type="button" onClick={() => onDone(false)} style={{ ...button, background: "transparent", color: "#444" }}>{no}</button>}
          <button ref={yesRef} type="button" onClick={() => onDone(true)} style={{ ...button, background: danger ? "#b42318" : "#111", color: "#fff" }}>{yes}</button>
        </div>
      </div>
    </div>
  );
}
