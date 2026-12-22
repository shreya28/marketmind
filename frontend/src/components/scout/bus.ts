/**
 * A tiny message bus between Scout and the pages.
 *
 * Commands go Scout → page (apply filters on the overview, move the map). A page registers a handler while it is
 * mounted; a command sent before the page has mounted (Scout navigated there first) waits up to 8 s for it.
 * Signals go page → Scout ("feasibility calculated", "report exported") so Scout can react.
 */
"use client";

import * as React from "react";

import type { ScoutAction } from "./actions";

type Handler = (a: ScoutAction) => void;
const handlers = new Map<string, Handler>();
const pending: { target: string; action: ScoutAction; at: number }[] = [];
const QUEUE_MS = 8000;

export function sendCommand(target: string, action: ScoutAction): void {
  const h = handlers.get(target);
  if (h) h(action);
  else pending.push({ target, action, at: Date.now() });
}

export function useScoutCommands(target: string, handler: Handler): void {
  const ref = React.useRef(handler);
  React.useEffect(() => { ref.current = handler; });
  React.useEffect(() => {
    const h: Handler = (a) => ref.current(a);
    handlers.set(target, h);
    const now = Date.now();
    for (let i = 0; i < pending.length; ) {
      const p = pending[i];
      if (p.target === target) {
        pending.splice(i, 1);
        if (now - p.at < QUEUE_MS) h(p.action);
      } else i++;
    }
    return () => { if (handlers.get(target) === h) handlers.delete(target); };
  }, [target]);
}

export type ScoutSignal = "feasibility:calculated" | "report:exported";
const SIGNAL = "mm-scout-signal";

export function scoutSignal(signal: ScoutSignal): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(SIGNAL, { detail: signal }));
}

export function useScoutSignals(on: (s: ScoutSignal) => void): void {
  const ref = React.useRef(on);
  React.useEffect(() => { ref.current = on; });
  React.useEffect(() => {
    const h = (e: Event) => ref.current((e as CustomEvent<ScoutSignal>).detail);
    window.addEventListener(SIGNAL, h);
    return () => window.removeEventListener(SIGNAL, h);
  }, []);
}

/**
 * "Take a tour" from outside Scout (header button, account menu). If Scout is hidden it is shown first; the request
 * waits here until Scout has mounted and picks it up.
 */
const TOUR_EVENT = "mm-scout-tour";
let pendingTour: string | null = null;

export function requestTour(scope: "all" | string = "all"): void {
  pendingTour = scope;
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(TOUR_EVENT));
}

export function useTourRequests(on: (scope: string) => void): void {
  const ref = React.useRef(on);
  React.useEffect(() => { ref.current = on; });
  React.useEffect(() => {
    const take = () => {
      if (pendingTour === null) return;
      const s = pendingTour;
      pendingTour = null;
      ref.current(s);
    };
    take();
    window.addEventListener(TOUR_EVENT, take);
    return () => window.removeEventListener(TOUR_EVENT, take);
  }, []);
}
