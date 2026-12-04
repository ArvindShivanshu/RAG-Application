import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, FileText, Maximize2, Minimize2 } from "lucide-react";

import type { RetrievedChunk } from "../types/rag";

interface CitationPillProps {
  filename: string;
  chunks?: RetrievedChunk[];
  contextText?: string;
  leadingSpace?: boolean;
}

const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "your",
  "are",
  "was",
  "were",
  "have",
  "has",
  "had",
  "into",
  "about",
  "which",
  "their",
  "there",
  "these",
  "those",
  "they",
  "them",
  "each",
  "only",
  "when",
  "what",
  "also",
  "such",
  "can",
  "may",
  "will",
  "must",
  "used",
  "using",
  "based",
  "provided",
  "documents",
  "document",
  "page",
  "slide",
  "sheet",
]);

function tokenizeKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  return Array.from(new Set(words));
}

function rankChunksForContext(
  chunks: RetrievedChunk[] | undefined,
  filename: string,
  contextText: string
): RetrievedChunk[] {
  if (!chunks || chunks.length === 0) return [];
  const targetLower = filename.trim().toLowerCase();
  const matching = chunks.filter((c) => c.filename.trim().toLowerCase() === targetLower);
  if (matching.length <= 1) return matching;

  const keywords = tokenizeKeywords(contextText);
  const pageHints = new Set<number>();
  for (const match of contextText.matchAll(/\bpage\s+(\d+)\b/gi)) {
    pageHints.add(Number(match[1]));
  }
  const slideHints = new Set<number>();
  for (const match of contextText.matchAll(/\bslide\s+(\d+)\b/gi)) {
    slideHints.add(Number(match[1]));
  }

  const bigrams: string[] = [];
  const rawWords = contextText
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  for (let i = 0; i + 1 < rawWords.length; i += 1) {
    bigrams.push(`${rawWords[i]} ${rawWords[i + 1]}`);
  }

  return [...matching].sort((a, b) => {
    const scoreChunk = (chunk: RetrievedChunk): number => {
      let score = chunk.similarity_score;
      const meta = chunk.source_metadata || {};
      const page = typeof meta.page === "number" ? meta.page : Number(meta.page);
      const slide = typeof meta.slide === "number" ? meta.slide : Number(meta.slide);

      if (Number.isFinite(page) && pageHints.has(page)) score += 100;
      if (Number.isFinite(slide) && slideHints.has(slide)) score += 100;

      const lowerContent = chunk.content.toLowerCase();
      for (const kw of keywords) {
        if (lowerContent.includes(kw)) score += 1.5;
      }
      for (const bg of bigrams) {
        if (lowerContent.includes(bg)) score += 3;
      }
      return score;
    };

    const diff = scoreChunk(b) - scoreChunk(a);
    return Math.abs(diff) > 1e-6 ? diff : a.chunk_index - b.chunk_index;
  });
}

function formatChunkLocation(chunk: RetrievedChunk): string {
  const meta = chunk.source_metadata || {};
  if (meta.page !== undefined && meta.page !== null) {
    return `Page ${String(meta.page)}`;
  }
  if (meta.slide !== undefined && meta.slide !== null) {
    return `Slide ${String(meta.slide)}`;
  }
  if (meta.sheet !== undefined && meta.sheet !== null) {
    return `Sheet: ${String(meta.sheet)}`;
  }
  return `Section ${chunk.chunk_index + 1}`;
}

function extractSmartExcerpt(content: string, contextText: string, maxChars = 320): string {
  const cleaned = content.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxChars) return cleaned;

  const keywords = tokenizeKeywords(contextText);
  let bestStart = 0;

  if (keywords.length > 0) {
    const lower = cleaned.toLowerCase();
    const step = 40;
    const windowSize = maxChars - 30;
    let bestHits = -1;

    for (let pos = 0; pos < Math.max(1, cleaned.length - windowSize); pos += step) {
      const slice = lower.slice(pos, pos + windowSize);
      let hits = 0;
      for (const kw of keywords) {
        if (slice.includes(kw)) hits += 1;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestStart = pos;
      }
    }
    if (bestHits <= 0) {
      bestStart = 0;
    }
  }

  // Keep clean word boundary start unless starting near beginning of chunk
  if (bestStart <= 24) {
    bestStart = 0;
  } else {
    const nextSpace = cleaned.indexOf(" ", bestStart);
    if (nextSpace !== -1 && nextSpace - bestStart < 36) {
      bestStart = nextSpace + 1;
    }
  }

  let end = Math.min(cleaned.length, bestStart + maxChars);
  if (end < cleaned.length) {
    const lastSpace = cleaned.lastIndexOf(" ", end);
    if (lastSpace > bestStart + Math.floor(maxChars * 0.55)) {
      end = lastSpace;
    }
  }

  const prefix = bestStart > 0 ? "... " : "";
  const suffix = end < cleaned.length ? "..." : "";
  return `${prefix}${cleaned.slice(bestStart, end).trim()}${suffix}`;
}

export function CitationPill({
  filename,
  chunks,
  contextText = "",
  leadingSpace = false,
}: CitationPillProps) {
  const rankedChunks = useMemo(
    () => rankChunksForContext(chunks, filename, contextText),
    [chunks, filename, contextText]
  );

  const [isHovered, setIsHovered] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placeAbove: boolean } | null>(
    null
  );

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const popoverId = useId();

  const hasPreview = rankedChunks.length > 0;
  const isOpen = hasPreview && (isHovered || isPinned);
  const safeIdx = Math.min(activeIdx, Math.max(0, rankedChunks.length - 1));
  const activeChunk = rankedChunks[safeIdx];

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setIsHovered(false);
    }, 130);
  }, [clearCloseTimer]);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const cardWidth = Math.min(376, window.innerWidth - 24);
    const estHeight = expanded ? 320 : 210;
    const margin = 12;

    const spaceBelow = window.innerHeight - rect.bottom;
    const placeAbove = spaceBelow < estHeight + 16 && rect.top > estHeight + 16;

    const left = Math.max(
      margin,
      Math.min(rect.left, window.innerWidth - cardWidth - margin)
    );
    const top = placeAbove ? Math.max(margin, rect.top - 8) : rect.bottom + 8;

    setCoords({ top, left, placeAbove });
  }, [expanded]);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();
    const onScrollOrResize = () => updatePosition();
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [isOpen, updatePosition]);

  useEffect(() => {
    if (!isPinned) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (
        triggerRef.current?.contains(target) ||
        cardRef.current?.contains(target)
      ) {
        return;
      }
      setIsPinned(false);
      setIsHovered(false);
      setExpanded(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsPinned(false);
        setIsHovered(false);
        setExpanded(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isPinned]);

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  useEffect(() => {
    setActiveIdx(0);
    setExpanded(false);
  }, [filename, rankedChunks.length]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-describedby={isOpen ? popoverId : undefined}
        aria-expanded={hasPreview ? isOpen : undefined}
        onMouseEnter={() => {
          if (!hasPreview) return;
          clearCloseTimer();
          setIsHovered(true);
        }}
        onMouseLeave={() => {
          if (!hasPreview || isPinned) return;
          scheduleClose();
        }}
        onFocus={() => {
          if (hasPreview) setIsHovered(true);
        }}
        onBlur={(e) => {
          if (cardRef.current?.contains(e.relatedTarget as Node | null)) return;
          if (!isPinned) setIsHovered(false);
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (!hasPreview) return;
          setIsPinned((prev) => !prev);
          setIsHovered(true);
        }}
        title={hasPreview ? `Preview source excerpt from ${filename}` : filename}
        className={`${leadingSpace ? "ml-1.5" : ""} inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium align-baseline transition ${
          hasPreview
            ? isOpen
              ? "cursor-pointer border-zinc-400 bg-zinc-200/80 text-zinc-950 dark:border-white/25 dark:bg-white/[0.16] dark:text-white"
              : "cursor-pointer border-zinc-200 bg-zinc-100 text-zinc-700 hover:border-zinc-300 hover:bg-zinc-200/70 hover:text-zinc-950 dark:border-white/[0.10] dark:bg-white/[0.08] dark:text-zinc-300 dark:hover:border-white/20 dark:hover:bg-white/[0.14] dark:hover:text-white"
            : "border-zinc-200 bg-zinc-100 text-zinc-700 dark:border-white/[0.08] dark:bg-zinc-900 dark:text-zinc-300"
        }`}
      >
        <FileText className="h-3 w-3 shrink-0 text-zinc-500 dark:text-zinc-400" />
        <span className="truncate">{filename}</span>
      </button>

      {isOpen &&
        activeChunk &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={cardRef}
            id={popoverId}
            role="tooltip"
            onMouseEnter={clearCloseTimer}
            onMouseLeave={() => {
              if (!isPinned) scheduleClose();
            }}
            style={{
              position: "fixed",
              left: `${coords.left}px`,
              top: `${coords.top}px`,
              transform: coords.placeAbove ? "translateY(-100%)" : undefined,
              width: "min(376px, calc(100vw - 24px))",
              zIndex: 60,
            }}
            className="rounded-xl border border-zinc-200/90 bg-white p-3.5 text-left shadow-xl ring-1 ring-black/5 dark:border-white/[0.12] dark:bg-[#202024] dark:ring-white/[0.04]"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" />
                <span className="truncate text-[13px] font-semibold text-zinc-950 dark:text-zinc-100">
                  {activeChunk.filename}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {rankedChunks.length > 1 && (
                  <div className="flex items-center gap-0.5 rounded-md border border-zinc-200 bg-zinc-50 px-1 py-0.5 text-[11px] text-zinc-600 dark:border-white/[0.10] dark:bg-white/[0.05] dark:text-zinc-300">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsPinned(true);
                        setActiveIdx(
                          (prev) => (prev - 1 + rankedChunks.length) % rankedChunks.length
                        );
                      }}
                      aria-label="Previous matching section"
                      className="cursor-pointer rounded p-0.5 hover:bg-zinc-200/70 dark:hover:bg-white/[0.1]"
                    >
                      <ChevronLeft className="h-3 w-3" />
                    </button>
                    <span className="px-1 font-mono text-[10px]">
                      {safeIdx + 1}/{rankedChunks.length}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsPinned(true);
                        setActiveIdx((prev) => (prev + 1) % rankedChunks.length);
                      }}
                      aria-label="Next matching section"
                      className="cursor-pointer rounded p-0.5 hover:bg-zinc-200/70 dark:hover:bg-white/[0.1]"
                    >
                      <ChevronRight className="h-3 w-3" />
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsPinned(true);
                    setExpanded((prev) => !prev);
                  }}
                  title={expanded ? "Compact excerpt" : "Show full chunk text"}
                  aria-label={expanded ? "Compact excerpt" : "Show full chunk text"}
                  className="cursor-pointer rounded-md p-1 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-white/[0.08] dark:hover:text-zinc-200"
                >
                  {expanded ? (
                    <Minimize2 className="h-3.5 w-3.5" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="mt-1 flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <span>{formatChunkLocation(activeChunk)}</span>
            </div>

            <p
              className={`mt-2 text-[12.5px] leading-relaxed text-zinc-700 dark:text-zinc-300 ${
                expanded ? "max-h-60 overflow-y-auto whitespace-pre-wrap pr-1" : ""
              }`}
            >
              {expanded
                ? activeChunk.content.trim()
                : extractSmartExcerpt(activeChunk.content, contextText)}
            </p>
          </div>,
          document.body
        )}
    </>
  );
}
