import { useState } from "react";
import { ChevronDown, ChevronRight, FileText } from "lucide-react";

import type { CitedSource, RetrievedChunk } from "../types/rag";

interface SourceCitationsProps {
  sources: CitedSource[];
  chunks: RetrievedChunk[];
}

export function SourceCitations({ sources, chunks }: SourceCitationsProps) {
  const [expanded, setExpanded] = useState(false);

  if (sources.length === 0 && chunks.length === 0) {
    return null;
  }

  const uniqueSources: CitedSource[] = [];
  const seenFilenames = new Set<string>();
  for (const src of sources) {
    const key = src.filename.toLowerCase();
    if (!seenFilenames.has(key)) {
      seenFilenames.add(key);
      uniqueSources.push(src);
    }
  }

  const citedDocIds = new Set(sources.map((src) => src.document_id));
  const displayedChunks =
    sources.length > 0 ? chunks.filter((c) => citedDocIds.has(c.document_id)) : chunks;

  return (
    <div className="mt-3.5 border-t border-white/10 pt-3">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-slate-300 transition hover:bg-white/5 hover:text-white"
      >
        <span className="flex flex-wrap items-center gap-1.5">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          )}
          <span className="text-slate-300">
            {uniqueSources.length > 0
              ? `Sources cited (${uniqueSources.length})`
              : `Retrieved excerpts checked (${chunks.length})`}
          </span>
          {uniqueSources.map((source) => (
            <span
              key={source.document_id}
              className="inline-flex items-center gap-1 rounded-full border border-indigo-400/25 bg-indigo-500/15 px-2 py-0.5 text-[11px] font-medium text-indigo-200"
            >
              <FileText className="h-3 w-3 text-indigo-300" />
              {source.filename}
            </span>
          ))}
        </span>
        <span className="shrink-0 text-[11px] text-slate-400">
          {expanded ? "Hide" : "Inspect"}
        </span>
      </button>

      {expanded && (
        <div className="mt-2.5 space-y-2.5">
          {displayedChunks.map((chunk) => {
            const page = chunk.source_metadata?.page;
            const similarityPct = Math.round(Math.max(0, chunk.similarity_score) * 100);

            return (
              <div
                key={chunk.chunk_id}
                className="rounded-xl border border-white/10 bg-slate-900/80 p-3 text-xs"
              >
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-medium text-slate-200">
                    <FileText className="h-3.5 w-3.5 text-sky-400" />
                    <span>{chunk.filename}</span>
                    <span className="text-slate-600">•</span>
                    <span className="text-slate-400">Chunk {chunk.chunk_index}</span>
                    {page !== undefined && page !== null && (
                      <>
                        <span className="text-slate-600">•</span>
                        <span className="text-slate-400">Page {String(page)}</span>
                      </>
                    )}
                  </div>
                  <span className="rounded-md border border-emerald-400/20 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-emerald-300">
                    {similarityPct}% match
                  </span>
                </div>
                <p className="whitespace-pre-wrap leading-relaxed text-slate-400">
                  {chunk.content}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
