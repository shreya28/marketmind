"use client";

/**
 * Scout's chat: a side panel on desktop, a bottom sheet on phones. Reply text is rendered as plain text (never
 * HTML). Figures from the database come with their source; model-written text is labelled as such.
 */
import { BellOff, Bell, Compass, ExternalLink, HelpCircle, Map as MapIcon, SendHorizontal, X } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { EvidenceBadge } from "@/components/evidence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";
import { cn } from "@/lib/utils";

import type { ScoutAction } from "./actions";
import { ScoutCharacter, type Mood } from "./character";
import type { AiLabel, Fact } from "./client";
import { moduleByKey, panelByKey } from "./knowledge";

export interface ChatMessage {
  id: number;
  role: "user" | "scout";
  text: string;
  label?: AiLabel | "guide"; // guide = Scout's own scripted words, no model involved
  notes?: string[]; // narration of actions taken
  facts?: Fact[];
  buttons?: { label: string; action: ScoutAction }[];
  panels?: { key: string; title: string; what: string }[];
  streaming?: boolean;
  error?: boolean;
}

export function buttonLabel(a: ScoutAction): string {
  switch (a.name) {
    case "navigate_to_module": return `Open ${moduleByKey(a.module)?.title ?? a.module}`;
    case "highlight_element":
    case "scroll_to_panel": return `Show ${panelByKey(a.panel)?.title ?? "panel"}`;
    case "open_record": return `Open ${a.kind} ${a.id}`;
    case "start_tour": return "Start the tour";
    default: return "Do it";
  }
}

const LABEL_TEXT: Record<AiLabel, string> = { cloud: "AI: cloud", local: "AI: local", offline: "offline" };
const LABEL_HINT: Record<AiLabel, string> = {
  cloud: "Answers come from a cloud model. Only module help, your question and public map data are sent.",
  local: "Answers come from the model running on this server. Nothing leaves it.",
  offline: "No model is reachable. Answers are quoted from the help pages.",
};

export function ChatPanel({
  open, mobile, messages, busy, label, quiet, suggestions, mood,
  onClose, onAsk, onAction, onToggleQuiet, onTour, onTourPage, onHelp, onHide, tourLabel,
}: {
  open: boolean; mobile: boolean; messages: ChatMessage[]; busy: boolean; label: AiLabel; quiet: boolean;
  suggestions: string[]; mood: Mood; tourLabel: string;
  onClose: () => void; onAsk: (q: string) => void; onAction: (a: ScoutAction) => void;
  onToggleQuiet: () => void; onTour: () => void; onTourPage: () => void; onHelp: () => void; onHide: () => void;
}) {
  const [text, setText] = React.useState("");
  const listRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, open]);

  React.useEffect(() => {
    if (open && !mobile) inputRef.current?.focus();
  }, [open, mobile]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const submit = () => {
    const q = text.trim();
    if (!q || busy) return;
    onAsk(q.slice(0, 600));
    setText("");
  };

  return (
    <section
      data-scout-self
      role="dialog"
      aria-modal={false}
      aria-label="Scout, your guide"
      className={cn(
        "fixed z-40 flex flex-col overflow-hidden border border-line bg-surface text-ink shadow-lg",
        mobile
          ? "inset-x-0 bottom-0 h-[min(88vh,720px)] rounded-t-[20px] border-b-0"
          : "right-5 bottom-5 h-[min(760px,calc(100vh-96px))] w-[min(440px,calc(100vw-40px))] rounded-[18px]",
      )}
    >
      <header className="flex items-center gap-2.5 border-b border-line bg-surface-2 px-3.5 py-2.5">
        <ScoutCharacter mood={mood} size={30} />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="font-display text-[17px]">Scout</p>
          <p className="truncate text-[13.5px] text-muted" title={LABEL_HINT[label]}>
            <Badge tone={label === "offline" ? "neutral" : label === "local" ? "primary" : "ochre"} className="mr-1.5 align-middle" data-testid="scout-ai-label">
              {LABEL_TEXT[label]}
            </Badge>
            {quiet ? "Quiet mode" : "Your guide to MarketMind"}
          </p>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label={quiet ? "Turn quiet mode off" : "Turn quiet mode on"} aria-pressed={quiet} onClick={onToggleQuiet} title={quiet ? "Quiet mode is on" : "Quiet mode"}>
          {quiet ? <BellOff /> : <Bell />}
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Close Scout chat" onClick={onClose}><X /></Button>
      </header>

      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3" aria-live="polite">
        {messages.map((m) => (
          <Message key={m.id} m={m} onAction={onAction} />
        ))}
        {busy && messages.at(-1)?.role === "user" && (
          <div className="flex items-center gap-2 text-[14.5px] text-muted"><Spinner className="size-3.5" />Thinking…</div>
        )}
      </div>

      <div className="border-t border-line px-3 pt-2.5 pb-3">
        <div className="-mx-3 mb-2 flex gap-1.5 overflow-x-auto px-3 pb-1 [scrollbar-width:thin]" aria-label="Suggestions">
          <Chip onClick={onTour}><Compass className="size-3.5" />{tourLabel}</Chip>
          <Chip onClick={onTourPage}><MapIcon className="size-3.5" />Tour this page</Chip>
          <Chip onClick={onHelp}><HelpCircle className="size-3.5" />What am I looking at?</Chip>
          {suggestions.filter((s) => !FIXED_CHIPS.has(s.toLowerCase())).slice(0, 2).map((s) => <Chip key={s} onClick={() => onAsk(s)} disabled={busy}>{s}</Chip>)}
        </div>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => { e.preventDefault(); submit(); }}
        >
          <textarea
            ref={inputRef}
            value={text}
            maxLength={600}
            rows={1}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
            placeholder="Ask about any page, or say “show me the map”"
            aria-label="Ask Scout"
            className="max-h-28 min-h-9 flex-1 resize-none rounded-[10px] border border-line-strong bg-surface px-3 py-2 text-[16px] outline-none placeholder:text-muted focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20"
          />
          <Button type="submit" size="icon" aria-label="Send" disabled={!text.trim() || busy}><SendHorizontal /></Button>
        </form>
        <div className="mt-1.5 flex items-center justify-between text-[13px] text-muted">
          <span>Scout can be wrong. Check figures against their source.</span>
          <button type="button" className="underline-offset-2 hover:underline" onClick={onHide}>Hide Scout</button>
        </div>
      </div>
    </section>
  );
}

/** Questions the fixed buttons already cover, so a suggestion never repeats one. */
const FIXED_CHIPS = new Set(["what am i looking at?", "give me the tour", "resume tour", "tour this page", "take a tour"]);

function Chip({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[14.5px] whitespace-nowrap text-ink-2 transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function Message({ m, onAction }: { m: ChatMessage; onAction: (a: ScoutAction) => void }) {
  if (m.role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-[14px] rounded-br-[4px] bg-primary px-3 py-2 text-[16px] leading-[1.6rem] whitespace-pre-wrap text-primary-ink">{m.text}</p>
      </div>
    );
  }
  return (
    <div className="max-w-[94%] space-y-1.5" data-testid="scout-message">
      {m.notes?.map((n, i) => (
        <p key={i} className="flex items-center gap-1.5 text-[15px] text-muted"><MapIcon className="size-3.5 shrink-0" />{n}</p>
      ))}
      {(m.text || m.streaming) && (
        <div className={cn("rounded-[14px] rounded-bl-[4px] border px-3 py-2 text-[16px] leading-[1.65rem]", m.error ? "border-danger/30 bg-danger-soft" : "border-line bg-surface-2")}>
          <p className="whitespace-pre-wrap">{m.text}{m.streaming && <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-primary/60 align-middle" />}</p>
          {m.label && m.label !== "guide" && !m.streaming && m.text && (
            <div className="mt-1.5">
              {m.label === "offline" ? <Badge tone="neutral">Quoted from the help pages</Badge> : <EvidenceBadge type="ai_generated" />}
            </div>
          )}
        </div>
      )}
      {m.panels && (
        <ul className="space-y-1.5">
          {m.panels.map((p) => (
            <li key={p.key} className="rounded-[10px] border border-line px-2.5 py-1.5 text-[16px] leading-6">
              <button type="button" className="font-medium text-primary hover:underline" onClick={() => onAction({ name: "highlight_element", panel: p.key })}>{p.title}</button>
              <span className="text-ink-2"> · {p.what}</span>
            </li>
          ))}
        </ul>
      )}
      {m.facts && m.facts.length > 0 && (
        <ul className="space-y-1.5" aria-label="Figures and their sources">
          {m.facts.map((f, i) => (
            <li key={i} className="rounded-[10px] border border-line bg-surface px-2.5 py-1.5 text-[16px] leading-6">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium text-ink">{f.label}:</span><span>{f.value}</span>
                <EvidenceBadge type={f.evidence} />
              </div>
              <p className="text-[14.5px] text-muted">
                Source: {f.source} · as of {new Date(f.as_of).toLocaleDateString("en-IN")}
                {f.link && <> · <Link href={f.link} className="inline-flex items-center gap-0.5 text-primary hover:underline">open<ExternalLink className="size-3" /></Link></>}
              </p>
            </li>
          ))}
        </ul>
      )}
      {m.buttons && m.buttons.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {m.buttons.map((b, i) => <Button key={i} size="sm" variant="secondary" onClick={() => onAction(b.action)}>{b.label}</Button>)}
        </div>
      )}
    </div>
  );
}
