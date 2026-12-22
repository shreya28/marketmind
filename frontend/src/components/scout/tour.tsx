"use client";

/**
 * The guided tour: a spotlight ring around one panel and a small card that explains it, with Back / Next,
 * "Skip this page", and "Explain more" (asks Scout's AI for a fuller explanation in the chat).
 * The spotlight ignores the pointer, so the page under it stays fully usable. Progress is saved after every step.
 */
import { ArrowLeft, ArrowRight, Sparkles, X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import * as React from "react";

import { Button } from "@/components/ui/button";

import { moduleByKey } from "./knowledge";
import type { TourStep } from "./lines";
import { intersects, type Rect } from "./placement";
import { progress } from "./tour-steps";

const CARD_W = 320;
const CARD_H = 190;

function cardSpot(t: Rect | null, v: { w: number; h: number }, mobile: boolean): Rect {
  const w = Math.min(CARD_W, v.w - 24);
  if (mobile) return { x: 12, y: v.h - CARD_H - 12, w, h: CARD_H };
  if (!t) return { x: Math.round((v.w - w) / 2), y: v.h - CARD_H - 32, w, h: CARD_H };
  const tries: Rect[] = [
    { x: t.x + t.w + 16, y: t.y, w, h: CARD_H },
    { x: t.x - w - 16, y: t.y, w, h: CARD_H },
    { x: t.x, y: t.y + t.h + 14, w, h: CARD_H },
    { x: t.x, y: t.y - CARD_H - 14, w, h: CARD_H },
  ];
  for (const c of tries) {
    const fits = c.x >= 8 && c.y >= 72 && c.x + c.w <= v.w - 8 && c.y + c.h <= v.h - 8;
    if (fits && !intersects(c, t, 4)) return c;
  }
  // No free side (the panel fills the screen): bottom-left corner of the viewport.
  return { x: 16, y: v.h - CARD_H - 16, w, h: CARD_H };
}

export function TourOverlay({
  steps, index, target, searching, mobile, onBack, onNext, onSkipPage, onClose, onExplain,
}: {
  steps: TourStep[]; index: number; target: HTMLElement | null; searching: boolean; mobile: boolean;
  onBack: () => void; onNext: () => void; onSkipPage: () => void; onClose: () => void; onExplain: () => void;
}) {
  const reduce = useReducedMotion();
  const [rect, setRect] = React.useState<Rect | null>(null);
  const [vp, setVp] = React.useState({ w: 1024, h: 768 });
  const nextRef = React.useRef<HTMLButtonElement>(null);
  const step = steps[index];

  React.useEffect(() => {
    const measure = () => {
      setVp({ w: window.innerWidth, h: window.innerHeight });
      if (target) {
        const r = target.getBoundingClientRect();
        setRect({ x: r.left, y: r.top, w: r.width, h: r.height });
      }
    };
    let raf = requestAnimationFrame(measure);
    const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure); };
    window.addEventListener("scroll", later, true);
    window.addEventListener("resize", later);
    const iv = setInterval(later, 500);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("scroll", later, true); window.removeEventListener("resize", later); clearInterval(iv); };
  }, [target]);

  React.useEffect(() => { nextRef.current?.focus({ preventScroll: true }); }, [index]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") onNext();
      else if (e.key === "ArrowLeft" && index > 0) onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNext, onBack, onClose, index]);

  if (!step) return null;
  const shown = target && step.panel ? rect : null;
  const card = cardSpot(shown, vp, mobile);
  const last = index === steps.length - 1;
  const pr = progress(steps, index);
  const pageTitle = moduleByKey(step.module)?.title ?? step.module;
  const lastPage = pr.page === pr.pages;

  return (
    <>
      {shown && (
        <motion.div
          data-scout-self
          data-testid="scout-spotlight"
          aria-hidden
          className="pointer-events-none fixed z-[45] rounded-[16px] ring-2 ring-primary"
          style={{ boxShadow: "0 0 0 9999px rgba(11, 19, 34, 0.38)" }}
          initial={false}
          animate={{ left: shown.x - 6, top: shown.y - 6, width: shown.w + 12, height: shown.h + 12 }}
          transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 30 }}
        />
      )}
      <motion.section
        data-scout-self
        data-testid="scout-tour"
        role="dialog"
        aria-modal={false}
        aria-label={`Tour: ${step.title}`}
        className="fixed z-[46] flex flex-col rounded-[14px] border border-line bg-surface p-3.5 text-ink shadow-lg"
        style={{ width: card.w, minHeight: CARD_H }}
        initial={false}
        animate={{ left: card.x, top: card.y }}
        transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 30 }}
      >
        <div className="mb-1 flex items-center justify-between gap-2">
          <p className="truncate text-[11.5px] text-muted" data-testid="scout-tour-progress">
            {pr.pages > 1 ? `${pageTitle} · page ${pr.page} of ${pr.pages} · ` : ""}{pr.step} of {pr.steps}
          </p>
          <button type="button" aria-label="Close the tour" onClick={onClose} className="rounded p-0.5 text-muted hover:text-ink"><X className="size-4" /></button>
        </div>
        <h3 className="font-display text-[16px] leading-6">{step.panel ? step.title : `Welcome to ${step.title}`}</h3>
        <p className="mt-0.5 flex-1 text-[13.5px] leading-5 text-ink-2">{step.text}</p>
        {step.panel && !shown && !searching && <p className="mt-1 text-[12px] text-muted">That panel isn&apos;t showing right now (it may need data first). Next moves on.</p>}
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          <button type="button" onClick={onExplain} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-primary hover:underline">
            <Sparkles className="size-3.5" />Explain more
          </button>
          {pr.pages > 1 && !lastPage && (
            <button type="button" onClick={onSkipPage} className="text-[12.5px] text-muted hover:text-ink hover:underline">Skip this page</button>
          )}
        </div>
        <div className="mt-2.5 flex items-center gap-2">
          <div className="mr-auto h-1 w-20 overflow-hidden rounded-full bg-sunken" aria-hidden>
            <div className="h-full rounded-full bg-primary" style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
          </div>
          <Button variant="ghost" size="sm" onClick={onBack} disabled={index === 0}><ArrowLeft />Back</Button>
          <Button ref={nextRef} size="sm" onClick={onNext}>{last ? "Finish" : <>Next<ArrowRight /></>}</Button>
        </div>
      </motion.section>
    </>
  );
}
