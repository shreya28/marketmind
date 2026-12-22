"use client";

import { CircleHelp, Quote, ShieldCheck, ShieldX } from "lucide-react";
import * as React from "react";

import { EvidenceBadge } from "@/components/evidence";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Details, Tooltip } from "@/components/ui/misc";
import { num, relative } from "@/lib/format";
import type { AskResult, Citation } from "@/lib/types";
import { cn } from "@/lib/utils";

import { chatBackendLabel, isGenerated } from "./labels";

export interface QaEntry {
  id: string;
  question: string;
  askedAt: string;
  scope: number;
  result: AskResult;
}

const MARKER = /\[(\d+)\]/g;

/** Answer text with [n] markers turned into superscript buttons that jump to the citation card. */
function AnswerText({ text, citations, onCite }: { text: string; citations: Citation[]; onCite: (n: number) => void }) {
  const known = new Set(citations.map((c) => c.n));
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(MARKER)) {
    const n = Number(m[1]);
    const at = m.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    parts.push(
      known.has(n) ? (
        <sup key={`${at}-${n}`} className="mx-px">
          <button
            type="button"
            onClick={() => onCite(n)}
            aria-label={`Show source ${n}`}
            className="tabular inline-grid min-w-4 cursor-pointer place-items-center rounded-[5px] bg-primary-soft px-1 text-[12.5px] leading-4 font-semibold text-primary hover:bg-primary hover:text-primary-ink focus-visible:outline-2 focus-visible:outline-primary"
          >
            {n}
          </button>
        </sup>
      ) : (
        <span key={`${at}-${n}`} className="text-muted">{m[0]}</span>
      ),
    );
    last = at + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <div className="text-[16px] leading-7 whitespace-pre-wrap text-ink">{parts}</div>;
}

export function AnswerCard({ entry }: { entry: QaEntry }) {
  const { result: r } = entry;
  const [active, setActive] = React.useState<number | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const cite = (n: number) => {
    document.getElementById(`cite-${entry.id}-${n}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    setActive(n);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setActive(null), 2400);
  };

  const generated = isGenerated(r.backend);

  return (
    <Card>
      <div className="border-b border-line bg-surface-2 px-5 py-3 rounded-t-[14px]">
        <p className="text-[16px] font-medium text-ink">{entry.question}</p>
        <p className="mt-0.5 text-[14px] text-muted">
          Asked {relative(entry.askedAt)}, {entry.scope ? `limited to ${entry.scope} ${entry.scope === 1 ? "document" : "documents"}` : "across all documents"}
        </p>
      </div>

      <div className="space-y-4 px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          {r.grounded ? (
            <Tooltip content="Every numbered marker links to the passage it was drawn from. Check the passages before relying on the answer.">
              <span><Badge tone="success"><ShieldCheck />Grounded in your documents</Badge></span>
            </Tooltip>
          ) : (
            <Tooltip content="The answer could not be tied to any passage in your documents, so it should not be relied on.">
              <span><Badge tone="warning"><ShieldX />Not grounded</Badge></span>
            </Tooltip>
          )}
          {generated ? <EvidenceBadge type="ai_generated" /> : r.backend === "extractive" ? <Badge tone="sage"><Quote />Quoted from documents</Badge> : null}
          <span className="text-[14px] text-muted">Answered by: {chatBackendLabel(r.backend)}</span>
        </div>

        <AnswerText text={r.answer} citations={r.citations} onCite={cite} />

        {!r.grounded && (
          <p className="flex items-start gap-2 rounded-[10px] bg-warning-soft px-3 py-2 text-[14.5px] leading-5 text-ink-2">
            <CircleHelp className="mt-0.5 size-4 shrink-0 text-warning" />
            {r.passages.length
              ? "No valid citation was found in this answer, so it could not be tied to the documents. Rephrase the question or check the retrieved passages below."
              : "No passage in the library matched this question. Upload a document that covers it, or rephrase using words the documents are likely to contain."}
          </p>
        )}

        {r.citations.length > 0 && (
          <section aria-label="Sources">
            <h3 className="mb-2 text-[15px] font-semibold text-ink">Sources</h3>
            <ol className="grid gap-2 md:grid-cols-2">
              {r.citations.map((c) => (
                <li
                  key={c.n}
                  id={`cite-${entry.id}-${c.n}`}
                  className={cn(
                    "scroll-mt-24 rounded-[10px] border border-line bg-surface px-3.5 py-2.5 transition-colors duration-500",
                    active === c.n && "border-primary bg-primary-soft/60",
                  )}
                >
                  <div className="flex items-start gap-2">
                    <span className="tabular mt-0.5 grid size-5 shrink-0 place-items-center rounded-[5px] bg-primary-soft text-[13px] font-semibold text-primary">{c.n}</span>
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-medium text-ink">{c.document_title ?? "Untitled document"}</p>
                      <p className="text-[14px] text-muted">{c.locator}{c.page && !c.locator.toLowerCase().includes("page") ? `, page ${c.page}` : ""}</p>
                    </div>
                  </div>
                  <p className="mt-1.5 line-clamp-4 text-[14.5px] leading-5 text-ink-2">{c.excerpt}</p>
                </li>
              ))}
            </ol>
          </section>
        )}

        {r.passages.length > 0 && (
          <Details summary={`Retrieved passages (${r.passages.length})`}>
            <p className="mb-3 text-[14px] leading-5 text-muted">
              Hybrid search: vector similarity and full-text rank, combined by reciprocal rank fusion. Higher score ranks
              first. Only these passages were given to the answer step.
            </p>
            <ol className="space-y-3">
              {r.passages.map((p, i) => (
                <li key={p.chunk_id} className="rounded-[8px] border border-line bg-surface px-3 py-2">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[14px]">
                    <span className="font-medium text-ink">[{i + 1}] {p.document_title ?? "Untitled document"}</span>
                    <span className="text-muted">{p.locator}</span>
                    <span className="tabular ml-auto text-muted">
                      Score {num(p.score, 4)}, vector {p.vector_sim === null ? "no match" : num(p.vector_sim, 3)}, text {p.text_rank === null ? "no match" : num(p.text_rank, 3)}
                    </span>
                  </div>
                  <p className="mt-1 text-[14.5px] leading-5 whitespace-pre-wrap text-ink-2">{p.excerpt}</p>
                </li>
              ))}
            </ol>
          </Details>
        )}
      </div>
    </Card>
  );
}
