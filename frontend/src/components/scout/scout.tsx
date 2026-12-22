"use client";

/**
 * Scout, the in-app guide. Mounted once in AppShell, so it lives across pages.
 *
 * Page-safety rules, enforced on every layout change:
 * - The wrapper ignores the pointer; only Scout himself, his bubble and his panels take clicks.
 * - Scout never overlaps maps, tables, dialogs, toasts or anything marked data-scout-avoid; when nothing is
 *   free he docks as a slim tab in the page gutter. His bubble never overlaps those or the panel he is talking
 *   about; when it can't fit, a "tap me" dot shows instead.
 * - He sits below dialogs (z-40 vs z-50), so a dialog always covers him, never the other way round.
 */
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { usePathname } from "next/navigation";
import * as React from "react";

import { useMe } from "@/hooks/use-auth";
import { useRegion } from "@/hooks/use-region";
import { ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { type ScoutAction, validateAction } from "./actions";
import { useScoutSignals, useTourRequests } from "./bus";
import { ScoutCharacter, type Mood } from "./character";
import { buttonLabel, ChatPanel, type ChatMessage } from "./chat-panel";
import { type AiLabel, getStatus, type HistoryItem, streamChat } from "./client";
import { explainPage, moduleByKey, moduleForPath } from "./knowledge";
import { EVENTS, explainError, FIRST_HELLO, GREETINGS, pick, REACT, SUGGESTIONS, TIPS } from "./lines";
import { placeBubble, placeScout, type Rect, visiblePart } from "./placement";
import { setPrefs, useScoutPrefs } from "./prefs";
import { panelElement, useActionRunner, waitForPanel } from "./runner";
import { TourOverlay } from "./tour";
import { buildTour, explainQuestion, nextPageIndex, type TourScope } from "./tour-steps";

const BLOCKERS =
  '.maplibregl-map, table, [role="dialog"]:not([data-scout-self]), [role="alertdialog"], [data-sonner-toast], ' +
  "[data-radix-popper-content-wrapper], [data-scout-avoid]";

const FIRST_TIP_MS = 15_000;
const SLEEPY_MS = 90_000;
const IDLE_BEFORE_TIP_MS = 5_000;

function useMediaQuery(q: string): boolean {
  return React.useSyncExternalStore(
    (cb) => { const m = window.matchMedia(q); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); },
    () => window.matchMedia(q).matches,
    () => false,
  );
}

const rectOf = (el: Element): Rect => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };

function busyTyping(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el.closest("[data-scout-self]")) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable || !!el.closest("form");
}

function somethingOpen(): boolean {
  return !!document.querySelector('[role="dialog"]:not([data-scout-self]), [role="alertdialog"], [data-radix-popper-content-wrapper], [role="menu"]');
}

interface Bubble { id: number; text: string; target?: HTMLElement | null; until: number; actions?: { label: string; run: () => void }[] }

let msgId = 1;

export function Scout() {
  const prefs = useScoutPrefs();
  const { data: me } = useMe();
  const region = useRegion();
  const pathname = usePathname();
  const mobile = useMediaQuery("(max-width: 639px)");
  const reduce = useReducedMotion();
  const mod = moduleForPath(pathname);
  const page = mod?.key ?? "overview";

  const status = useQuery({ queryKey: ["scout-status"], queryFn: getStatus, staleTime: 60_000, retry: false, enabled: !prefs.hidden });
  const [streamLabel, setLabel] = React.useState<AiLabel | null>(null); // the provider that answered last
  const label: AiLabel = streamLabel ?? status.data?.label ?? "offline";

  const [chatOpen, setChatOpen] = React.useState(false);
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [bubble, setBubble] = React.useState<Bubble | null>(null);
  const [dot, setDot] = React.useState<string | null>(null); // a message waiting behind the "tap me" dot
  const [mood, setMoodState] = React.useState<Mood>("happy");
  const [waving, setWaving] = React.useState(false);
  const [focus, setFocus] = React.useState<{ el: HTMLElement; until: number } | null>(null);
  const [tourIndex, setTourIndex] = React.useState<number | null>(null);
  const [tourFound, setTourFound] = React.useState<{ index: number; el: HTMLElement | null } | null>(null);
  const tourTarget = tourFound && tourFound.index === tourIndex ? tourFound.el : null;
  const [pos, setPos] = React.useState<{ rect: Rect; docked: boolean; bubble: { rect: Rect } | null; bubbleId: number | null } | null>(null);

  const moodTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastActivity = React.useRef(0);
  const nextTipAt = React.useRef(0);
  const pointerDown = React.useRef(false);
  const sleepy = React.useRef(false);
  const lastLine = React.useRef<string>("");
  const scoutNavAt = React.useRef(0);
  const reacted = React.useRef(new Set<string>());
  const pokes = React.useRef<number[]>([]);
  const abort = React.useRef<AbortController | null>(null);

  const quiet = prefs.quiet;
  const [tourScope, setTourScope] = React.useState<TourScope>("all");
  const tourSteps = React.useMemo(() => buildTour(me?.role, tourScope), [me?.role, tourScope]);
  const allSteps = React.useMemo(() => buildTour(me?.role, "all"), [me?.role]);
  const scopeRequest = React.useRef<TourScope | null>(null);

  const setMood = React.useCallback((m: Mood, ms = 0) => {
    clearTimeout(moodTimer.current);
    setMoodState(m);
    if (ms) moodTimer.current = setTimeout(() => setMoodState(sleepy.current ? "sleepy" : "happy"), ms);
  }, []);

  /** Say something in a bubble (or behind the dot when there's no room). Reactions respect quiet mode. */
  const say = React.useCallback((text: string, opts: { target?: HTMLElement | null; mood?: Mood; force?: boolean; actions?: Bubble["actions"]; ms?: number } = {}) => {
    if (!opts.force && quiet) return;
    lastLine.current = text;
    setDot(null);
    setBubble({ id: msgId++, text, target: opts.target, actions: opts.actions, until: Date.now() + (opts.ms ?? Math.max(4500, text.length * 60)) });
    if (opts.mood) setMood(opts.mood, 2400);
  }, [quiet, setMood]);

  const pushMessage = React.useCallback((m: Omit<ChatMessage, "id">) => {
    const id = msgId++;
    setMessages((cur) => [...cur.slice(-40), { ...m, id }]);
    return id;
  }, []);
  const patchMessage = React.useCallback((id: number, fn: (m: ChatMessage) => ChatMessage) => {
    setMessages((cur) => cur.map((m) => (m.id === id ? fn(m) : m)));
  }, []);

  // ---------- actions ----------
  const helpForPage = React.useCallback(() => {
    const m = mod ?? moduleByKey("overview")!;
    const e = explainPage(m);
    pushMessage({
      role: "scout", label: "guide",
      text: `${e.title}: ${e.summary}\n\nLabels tell you where each figure came from: ${e.evidence.map((x) => `“${x.label}” ${x.meaning.charAt(0).toLowerCase()}${x.meaning.slice(1)}`).join(" ")}`,
      panels: e.panels.filter((p) => panelElement(p.key)),
    });
    setChatOpen(true);
  }, [mod, pushMessage]);

  /** Go to step i of the tour (scope "all" = every page; a module key = just that page). */
  const startTourAt = React.useCallback((i: number, scope: TourScope = tourScope) => {
    const steps = buildTour(me?.role, scope);
    if (!steps.length) return;
    const idx = Math.min(Math.max(0, i), steps.length - 1);
    setTourScope(scope);
    setBubble(null);
    if (mobile) setChatOpen(false);
    setTourIndex(idx);
    if (scope === "all") setPrefs({ tourStep: idx }); // only the full tour is resumable
  }, [tourScope, me?.role, mobile]);

  const runner = useActionRunner({
    focusPanel: (el) => {
      el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      setFocus({ el, until: Date.now() + 5000 });
    },
    startTour: () => {
      const scope = scopeRequest.current ?? "all";
      scopeRequest.current = null;
      startTourAt(scope === "all" ? (prefs.tourStep ?? 0) : 0, scope);
    },
    nextStep: () => startTourAt((tourIndex ?? prefs.tourStep ?? -1) + 1),
    helpForPage,
    setQuiet: (on) => setPrefs({ quiet: on }),
  });

  const run = React.useCallback(async (a: unknown, source: "chat" | "tour" | "ui") => {
    scoutNavAt.current = Date.now();
    const r = await runner(a, source);
    const moves = (a as { name?: string })?.name;
    if (r.ok && mobile && moves && !["toggle_quiet_mode", "open_help_for_current_page"].includes(moves)) setChatOpen(false);
    return r;
  }, [runner, mobile]);

  const beginTour = React.useCallback((scope: TourScope) => {
    if (prefs.hidden) setPrefs({ hidden: false });
    scopeRequest.current = scope;
    void run({ name: "start_tour" }, "ui");
  }, [prefs.hidden, run]);

  useTourRequests((scope) => beginTour(scope));

  // ---------- chat ----------
  const ask = React.useCallback(async (question: string) => {
    if (busy) return;
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    const history: HistoryItem[] = messages
      .filter((m) => m.text && !m.error && !m.streaming)
      .slice(-6)
      .map((m) => ({
        role: m.role === "user" ? "user" : "assistant",
        text: m.text.slice(0, 1200),
        ...(m.role === "scout" && m.label && m.label !== "guide" ? { label: m.label } : {}),
      }));
    pushMessage({ role: "user", text: question });
    setBusy(true);
    setMood("thinking");
    const id = pushMessage({ role: "scout", text: "", streaming: true, notes: [], buttons: [] });
    try {
      for await (const ev of streamChat({ question, page, region_id: region?.id, history }, ctl.signal)) {
        switch (ev.type) {
          case "meta":
            setLabel(ev.label);
            patchMessage(id, (m) => ({ ...m, label: ev.label }));
            break;
          case "say":
            patchMessage(id, (m) => ({ ...m, notes: [...(m.notes ?? []), ev.text] }));
            break;
          case "action": {
            const r = await run(ev.action, "chat");
            if (!r.ok) patchMessage(id, (m) => ({ ...m, notes: [...(m.notes ?? []), r.message] }));
            break;
          }
          case "suggest": {
            const v = validateAction(ev.action, { role: me?.role });
            if (v.ok) patchMessage(id, (m) => ({ ...m, buttons: [...(m.buttons ?? []), { label: buttonLabel(v.action), action: v.action }] }));
            break;
          }
          case "delta":
            patchMessage(id, (m) => ({ ...m, text: m.text + ev.text }));
            break;
          case "facts":
            patchMessage(id, (m) => ({ ...m, facts: ev.facts }));
            break;
        }
      }
      patchMessage(id, (m) => ({ ...m, streaming: false, label: m.label ?? "guide" }));
      setMood("happy", 0);
    } catch (err) {
      if (ctl.signal.aborted) return;
      const text = err instanceof ApiError && err.status === 429
        ? "You're asking faster than I can think. Give me a few minutes."
        : err instanceof ApiError && err.status === 404
          ? "Scout's chat is switched off on this server."
          : "I couldn't reach the server just now. Try again in a moment.";
      patchMessage(id, (m) => ({ ...m, text, streaming: false, error: true, label: "guide" }));
      setMood("surprised", 2000);
    } finally {
      setBusy(false);
    }
  }, [busy, messages, page, region?.id, me?.role, pushMessage, patchMessage, run, setMood]);

  React.useEffect(() => () => abort.current?.abort(), []);

  const openChat = React.useCallback(() => {
    setBubble(null);
    setChatOpen(true);
    setMessages((cur) => {
      const extra: ChatMessage[] = [];
      if (dot) extra.push({ id: msgId++, role: "scout", text: dot, label: "guide" });
      if (!cur.length && !dot) extra.push({ id: msgId++, role: "scout", text: "Hi! Ask me about any page, or tap a suggestion below.", label: "guide" });
      return [...cur, ...extra];
    });
    setDot(null);
  }, [dot]);

  const poke = React.useCallback(() => {
    const now = Date.now();
    pokes.current = [...pokes.current.filter((t) => now - t < 3000), now];
    if (sleepy.current) { sleepy.current = false; setMood("surprised", 1200); }
    if (pokes.current.length >= 5) {
      pokes.current = [];
      setChatOpen(false);
      say(pick(EVENTS.pokeTooMuch, lastLine.current), { mood: "surprised", force: true });
      return;
    }
    setMood("laughing", 700);
    if (chatOpen) setChatOpen(false);
    else openChat();
  }, [chatOpen, openChat, say, setMood]);

  // ---------- greeting on each module ----------
  React.useEffect(() => {
    if (prefs.hidden) return;
    const t = setTimeout(() => {
      if (chatOpen || tourIndex !== null || Date.now() - scoutNavAt.current < 4000) return;
      if (!prefs.greeted) {
        setPrefs({ greeted: true });
        setWaving(true);
        setTimeout(() => setWaving(false), 1600);
        say(FIRST_HELLO, {
          mood: "excited", force: true, ms: 20_000,
          actions: [
            { label: "Take the tour", run: () => beginTour("all") },
            { label: "Not now", run: () => setBubble(null) },
          ],
        });
        return;
      }
      const lines = GREETINGS[page];
      if (lines) say(pick(lines, lastLine.current));
    }, 900);
    return () => clearTimeout(t);
    // Greet once per module change only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, prefs.hidden]);

  // ---------- activity, idle tips, sleepiness ----------
  React.useEffect(() => {
    if (prefs.hidden) return;
    if (!lastActivity.current) lastActivity.current = Date.now();
    if (!nextTipAt.current) nextTipAt.current = Date.now() + FIRST_TIP_MS;
    const active = () => {
      lastActivity.current = Date.now();
      if (sleepy.current) { sleepy.current = false; setMood("happy"); }
    };
    const down = () => { pointerDown.current = true; active(); };
    const up = () => { pointerDown.current = false; };
    window.addEventListener("pointermove", active, { passive: true });
    window.addEventListener("keydown", active);
    window.addEventListener("wheel", active, { passive: true });
    window.addEventListener("scroll", active, { passive: true, capture: true });
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    const iv = setInterval(() => {
      const now = Date.now();
      const idle = now - lastActivity.current;
      if (!sleepy.current && idle > SLEEPY_MS && !chatOpen && tourIndex === null) {
        sleepy.current = true;
        setMood("sleepy");
        if (!quiet && !bubble) say(EVENTS.sleepy[0]);
        return;
      }
      if (quiet || chatOpen || bubble || tourIndex !== null || document.hidden) return;
      if (pointerDown.current || busyTyping() || somethingOpen()) { nextTipAt.current = Math.max(nextTipAt.current, now + 4000); return; }
      if (now >= nextTipAt.current && idle >= IDLE_BEFORE_TIP_MS && idle < SLEEPY_MS) {
        say(pick([...(TIPS[page] ?? []), ...TIPS.any], lastLine.current));
        nextTipAt.current = now + 20_000 + Math.random() * 20_000;
      }
    }, 1000);
    return () => {
      clearInterval(iv);
      window.removeEventListener("pointermove", active);
      window.removeEventListener("keydown", active);
      window.removeEventListener("wheel", active);
      window.removeEventListener("scroll", active, { capture: true });
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
    };
  }, [prefs.hidden, quiet, chatOpen, bubble, tourIndex, page, say, setMood]);

  // ---------- reactions ----------
  useScoutSignals((s) => {
    if (s === "feasibility:calculated") say(pick(EVENTS.feasibilityDone, lastLine.current), { mood: "excited" });
    if (s === "report:exported") say(pick(EVENTS.reportExported, lastLine.current), { mood: "excited" });
  });

  React.useEffect(() => {
    if (prefs.hidden) return;
    let hiddenAt = 0;
    const vis = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 30_000) say(pick(EVENTS.welcomeBack, lastLine.current), { mood: "happy" });
    };
    document.addEventListener("visibilitychange", vis);

    let hoverTimer: ReturnType<typeof setTimeout> | undefined;
    const over = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.("[data-scout-react]") as HTMLElement | null;
      clearTimeout(hoverTimer);
      if (!el) return;
      const key = el.dataset.scoutReact ?? "";
      if (!REACT[key] || reacted.current.has(key)) return;
      hoverTimer = setTimeout(() => {
        if (chatOpen || tourIndex !== null || pointerDown.current) return;
        reacted.current.add(key);
        say(pick(REACT[key]), { target: el, mood: "thinking" });
      }, 900);
    };
    document.addEventListener("pointerover", over);

    // Error toasts and empty results. The toast's words are read as data to pick an explanation, never obeyed.
    const seen = new WeakSet<Element>();
    const mo = new MutationObserver(() => {
      document.querySelectorAll('[data-sonner-toast][data-type="error"]').forEach((t) => {
        if (seen.has(t)) return;
        seen.add(t);
        say(explainError((t.textContent ?? "").slice(0, 300)), { mood: "surprised" });
      });
      document.querySelectorAll("[data-scout-empty]").forEach((t) => {
        if (seen.has(t)) return;
        seen.add(t);
        if (page === "directory" || page === "competitors") say(EVENTS.emptySearch[page] ?? EVENTS.emptySearch.any, { target: t as HTMLElement, mood: "thinking" });
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("visibilitychange", vis);
      document.removeEventListener("pointerover", over);
      clearTimeout(hoverTimer);
      mo.disconnect();
    };
  }, [prefs.hidden, chatOpen, tourIndex, page, say]);

  // ---------- tour ----------
  React.useEffect(() => {
    if (tourIndex === null) return;
    const step = tourSteps[tourIndex];
    if (!step) return;
    let cancelled = false;
    (async () => {
      const m = moduleByKey(step.module);
      if (m && window.location.pathname !== m.route) {
        scoutNavAt.current = Date.now();
        await run({ name: "navigate_to_module", module: step.module }, "tour");
      }
      // A page's introduction step has no panel: show the page from the top.
      const el = step.panel ? await waitForPanel(step.panel, 6000) : null;
      if (cancelled) return;
      if (el) el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      else if (!step.panel) window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
      setTourFound({ index: tourIndex, el });
      setMood("excited", 900);
    })();
    return () => { cancelled = true; };
  }, [tourIndex, tourSteps, run, reduce, setMood]);

  const endTour = (finished: boolean) => {
    setTourIndex(null);
    if (tourScope === "all") setPrefs({ tourStep: finished ? null : tourIndex });
    if (finished) say(tourScope === "all" ? "That's the tour. Tap me any time you want a hand." : "That's this page. Tap me if anything is unclear.", { mood: "laughing", force: true });
  };


  // ---------- placement ----------
  React.useEffect(() => {
    if (prefs.hidden) return;
    let raf = 0;
    const measure = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const v = { w: window.innerWidth, h: window.innerHeight };
        const blockers: Rect[] = [];
        document.querySelectorAll(BLOCKERS).forEach((el) => {
          if (el.closest("[data-scout-self]")) return;
          const p = visiblePart(rectOf(el), v);
          if (p) blockers.push(p);
        });
        const now = Date.now();
        const targetEl = bubble?.target ?? (focus && focus.until > now ? focus.el : null);
        const target = targetEl && targetEl.isConnected ? visiblePart(rectOf(targetEl), v) : null;
        const main = document.getElementById("main");
        const size = mobile ? 44 : 60;
        const p = mobile
          ? { rect: { x: v.w - 14, y: v.h - 150, w: 14, h: 44 }, docked: true }
          : placeScout({ viewport: v, size, blockers, target, leftEdge: main ? main.getBoundingClientRect().left : 0 });
        let b: { rect: Rect } | null = null;
        if (bubble && !p.docked) {
          const bw = 248;
          const bh = 22 * Math.ceil(bubble.text.length / 30) + 24 + (bubble.actions?.length ? 40 : 0);
          b = placeBubble({ scout: p.rect, bubble: { w: bw, h: bh }, viewport: v, blockers, target });
        }
        if (bubble && !b) {
          // No room beside Scout without covering something: keep the words behind the "tap me" dot.
          setDot(bubble.text);
          setBubble(null);
        }
        setPos({ rect: p.rect, docked: p.docked, bubble: b, bubbleId: bubble && b ? bubble.id : null });
      });
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { passive: true, capture: true });
    const mo = new MutationObserver(measure);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-state", "class"] });
    const iv = setInterval(measure, 1200);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, { capture: true });
      mo.disconnect();
      clearInterval(iv);
    };
  }, [prefs.hidden, bubble, focus, mobile]);

  // Bubbles expire on their own.
  React.useEffect(() => {
    if (!bubble) return;
    const t = setTimeout(() => setBubble(null), Math.max(0, bubble.until - Date.now()));
    return () => clearTimeout(t);
  }, [bubble]);

  React.useEffect(() => {
    if (!focus) return;
    const t = setTimeout(() => setFocus(null), Math.max(0, focus.until - Date.now()));
    return () => clearTimeout(t);
  }, [focus]);

  if (prefs.hidden || !me || status.data?.enabled === false) return null;

  const tourLabel = prefs.tourStep !== null && allSteps.length ? `Resume tour (${Math.min(prefs.tourStep + 1, allSteps.length)}/${allSteps.length})` : "Take the tour";
  const spring = reduce ? { duration: 0 } : { type: "spring" as const, stiffness: 140, damping: 20 };
  const focusRect = focus && focus.el.isConnected ? rectOf(focus.el) : null;

  return (
    <div data-scout-self className="pointer-events-none fixed inset-0 z-40">
      {/* Brief highlight ring for highlight_element / scroll_to_panel. Never takes clicks. */}
      {focusRect && (
        <motion.div
          aria-hidden
          data-testid="scout-highlight"
          className="fixed rounded-[16px] ring-2 ring-primary ring-offset-2 ring-offset-bg"
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 1, 1, 0.6, 1] }}
          transition={{ duration: reduce ? 0 : 1.6 }}
          style={{ left: focusRect.x - 4, top: focusRect.y - 4, width: focusRect.w + 8, height: focusRect.h + 8 }}
        />
      )}

      {pos && !chatOpen && (
        pos.docked ? (
          <motion.button
            type="button"
            data-testid="scout-dock"
            aria-label={dot ? "Scout has something to tell you. Open Scout" : "Open Scout, your guide"}
            onClick={poke}
            className="pointer-events-auto fixed top-0 left-0 grid place-items-center rounded-l-full border border-r-0 border-[color:var(--scout-ring)] bg-[color:var(--scout-dial)] shadow-md"
            style={{ width: pos.rect.w, height: pos.rect.h }}
            initial={false}
            animate={{ x: pos.rect.x, y: pos.rect.y }}
            transition={spring}
          >
            <span aria-hidden className="block h-4 w-1 rounded-full bg-[color:var(--scout-needle)]" />
            {dot && <span data-testid="scout-dot" className="absolute -top-1 -left-1 size-2.5 rounded-full bg-[color:var(--scout-needle)] ring-2 ring-bg" />}
          </motion.button>
        ) : (
          <motion.button
            type="button"
            data-testid="scout"
            aria-label={dot ? "Scout has something to tell you. Open Scout" : "Open Scout, your guide"}
            onClick={poke}
            className="pointer-events-auto fixed top-0 left-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-primary"
            initial={false}
            animate={{ x: pos.rect.x, y: pos.rect.y }}
            transition={spring}
            whileHover={reduce ? undefined : { scale: 1.06 }}
            whileTap={reduce ? undefined : { scale: 0.94 }}
          >
            <ScoutCharacter mood={mood} waving={waving} size={pos.rect.w} />
            {dot && (
              <span data-testid="scout-dot" className="absolute top-1 right-0 flex size-3.5">
                {!reduce && <span className="absolute inline-flex size-full animate-ping rounded-full bg-[color:var(--scout-needle)] opacity-60" />}
                <span className="relative inline-flex size-3.5 rounded-full bg-[color:var(--scout-needle)] ring-2 ring-bg" />
              </span>
            )}
          </motion.button>
        )
      )}

      <AnimatePresence>
        {bubble && pos?.bubble && pos.bubbleId === bubble.id && !chatOpen && (
          <motion.div
            key={bubble.id}
            data-testid="scout-bubble"
            role="status"
            className={cn("pointer-events-auto fixed top-0 left-0 cursor-pointer rounded-[14px] border border-line bg-surface px-3 py-2 text-[13px] leading-5 text-ink shadow-lg")}
            style={{ width: pos.bubble.rect.w }}
            initial={{ opacity: 0, x: pos.bubble.rect.x, y: pos.bubble.rect.y + 6 }}
            animate={{ opacity: 1, x: pos.bubble.rect.x, y: pos.bubble.rect.y }}
            exit={{ opacity: 0 }}
            transition={reduce ? { duration: 0 } : { duration: 0.18 }}
            onClick={() => { setBubble(null); openChat(); }}
          >
            {bubble.text}
            {bubble.actions && (
              <span className="mt-2 flex gap-1.5">
                {bubble.actions.map((a, i) => (
                  <Button key={a.label} size="sm" variant={i === 0 ? "primary" : "ghost"} onClick={(e) => { e.stopPropagation(); setBubble(null); a.run(); }}>{a.label}</Button>
                ))}
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="pointer-events-auto">
        <ChatPanel
          open={chatOpen}
          mobile={mobile}
          messages={messages}
          busy={busy}
          label={label}
          quiet={quiet}
          mood={busy ? "thinking" : mood === "sleepy" ? "happy" : mood}
          suggestions={SUGGESTIONS[page] ?? []}
          tourLabel={tourLabel}
          onClose={() => setChatOpen(false)}
          onAsk={ask}
          onAction={(a: ScoutAction) => { void run(a, "ui"); }}
          onToggleQuiet={() => {
            const on = !quiet;
            void run({ name: "toggle_quiet_mode", on }, "ui");
            pushMessage({ role: "scout", label: "guide", text: on ? "Quiet mode on. No tips or reactions; I'll still answer when you ask." : "Quiet mode off. I'll chip in now and then." });
          }}
          onTour={() => beginTour("all")}
          onTourPage={() => beginTour(page)}
          onHelp={() => { void run({ name: "open_help_for_current_page" }, "ui"); }}
          onHide={() => { setChatOpen(false); setPrefs({ hidden: true }); }}
        />
      </div>

      {tourIndex !== null && tourSteps[tourIndex] && (
        <div className="pointer-events-auto">
          <TourOverlay
            steps={tourSteps}
            index={tourIndex}
            target={tourTarget}
            searching={!tourFound || tourFound.index !== tourIndex}
            mobile={mobile}
            onBack={() => startTourAt(tourIndex - 1)}
            onNext={() => (tourIndex >= tourSteps.length - 1 ? endTour(true) : startTourAt(tourIndex + 1))}
            onSkipPage={() => {
              const j = nextPageIndex(tourSteps, tourIndex);
              if (j >= tourSteps.length) endTour(true);
              else startTourAt(j);
            }}
            onClose={() => endTour(false)}
            onExplain={() => {
              const step = tourSteps[tourIndex];
              setChatOpen(true);
              void ask(explainQuestion(step, moduleByKey(step.module)?.title ?? step.module));
            }}
          />
        </div>
      )}

    </div>
  );
}
