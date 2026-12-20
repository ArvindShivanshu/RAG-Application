import { Fragment, type ReactNode } from "react";
import katex from "katex";

import type { RetrievedChunk } from "../types/rag";
import { CitationPill } from "./CitationPill";
import {
  GenerativeWidget,
  tryParseWidgetJson,
  WIDGET_FENCE_KINDS,
  type WidgetFenceKind,
  WidgetLoadingCard,
} from "./GenerativeWidgets";

interface FormattedAnswerProps {
  content: string;
  chunks?: RetrievedChunk[];
  isStreaming?: boolean;
}

export const FILE_EXT_PATTERN =
  "(?:pdf|docx|pptx|xlsx|csv|tsv|txt|md|markdown|rst|html?|json|xml|ya?ml|log)";
const CITE_LOC_SUFFIX = "(?:\\s*\\|\\s*[^\\]\\n]+)?";

const INLINE_REGEX = new RegExp(
  `(\`[^\`]+\`|\\*\\*[^*\\n]+\\*\\*|\\$(?![\\s),.;:])[^$\\n]*?(?<![\\s\\\\])\\$|\\\\\\([^)\\n]+\\\\\\)|\\s*\\[[^\\]\\n]+\\.${FILE_EXT_PATTERN}${CITE_LOC_SUFFIX}\\](?!\\()(?:\\s*[.,;:!?])?)`,
  "gi"
);

const CITATION_TAG_RE = new RegExp(
  `\\[([^\\]\\n|]+\\.${FILE_EXT_PATTERN})${CITE_LOC_SUFFIX}\\](?!\\()`,
  "gi"
);
const CITE_TOKEN_RE = new RegExp(
  `^(\\s*)\\[([^\\]\\n|]+\\.${FILE_EXT_PATTERN})${CITE_LOC_SUFFIX}\\](?:\\s*([.,;:!?]))?$`,
  "i"
);
const SINGLE_FILE_RE = new RegExp(`\\.${FILE_EXT_PATTERN}$`, "i");

function splitCitedFilenames(raw: string): string[] {
  const parts = raw
    .split(/,\s*/)
    .map((p) => p.replace(/\s*\|.*$/, "").trim())
    .filter(Boolean);
  if (parts.length > 1 && parts.every((part) => SINGLE_FILE_RE.test(part))) {
    return parts;
  }
  return [raw.replace(/\s*\|.*$/, "").trim()];
}
const LIST_ITEM_RE = /^\s*(?:[-*+]|\d+\.)\s+/;
const TABLE_DIVIDER_RE = /^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*(?::?-{2,}:?\s*\|?)?\s*$/;

type TableAlignment = "left" | "center" | "right" | null;

function isTableStart(lines: string[], idx: number): boolean {
  return (
    idx + 1 < lines.length &&
    lines[idx].includes("|") &&
    TABLE_DIVIDER_RE.test(lines[idx + 1])
  );
}

function parseTableCells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return inner.split("|").map((cell) => cell.trim());
}

function parseTableAlignments(dividerLine: string): TableAlignment[] {
  return parseTableCells(dividerLine).map((cell) => {
    const startsColon = cell.startsWith(":");
    const endsColon = cell.endsWith(":");
    if (startsColon && endsColon) return "center";
    if (endsColon) return "right";
    if (startsColon) return "left";
    return null;
  });
}

function dedupeSegmentCitations(segment: string, stripAll = false): string {
  const matches = Array.from(segment.matchAll(new RegExp(CITATION_TAG_RE.source, "gi")));
  if (matches.length === 0 || (matches.length <= 1 && !stripAll)) {
    return segment;
  }

  const keepStarts = new Set<number>();
  if (!stripAll) {
    const seen = new Set<string>();
    for (let i = matches.length - 1; i >= 0; i -= 1) {
      const m = matches[i];
      const key = m[1].trim().toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        keepStarts.add(m.index ?? 0);
      }
    }
    if (keepStarts.size === matches.length) {
      return segment;
    }
  }

  let out = "";
  let cursor = 0;
  for (const match of matches) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    out += segment.slice(cursor, start);
    cursor = end;
    if (keepStarts.has(start)) {
      out += match[0];
      continue;
    }

    const beforeTrimmed = out.replace(/[ \t]+$/, "");
    const after = segment.slice(cursor);
    const afterTrimmed = after.replace(/^[ \t]+/, "");
    const hadSpace = beforeTrimmed.length < out.length || afterTrimmed.length < after.length;
    out = beforeTrimmed;
    if (
      hadSpace &&
      beforeTrimmed.length > 0 &&
      afterTrimmed.length > 0 &&
      !/[\n(\[]$/.test(beforeTrimmed) &&
      !/^[\n.,;:!?)\]]/.test(afterTrimmed)
    ) {
      out += " ";
    }
    cursor += after.length - afterTrimmed.length;
  }

  out += segment.slice(cursor);
  return out;
}

function dedupeNonTableBlock(block: string): string {
  const lines = block.split("\n");
  const isListBlock = lines.some((line) => LIST_ITEM_RE.test(line));
  const distinctFiles = new Set<string>();
  for (const match of block.matchAll(new RegExp(CITATION_TAG_RE.source, "gi"))) {
    distinctFiles.add(match[1].trim().toLowerCase());
  }
  if (!isListBlock || distinctFiles.size <= 1) {
    return dedupeSegmentCitations(block);
  }
  return lines.map((line) => dedupeSegmentCitations(line)).join("\n");
}

function dedupeBlockWithTables(block: string): string {
  const lines = block.split("\n");
  if (!lines.slice(1).some((line) => TABLE_DIVIDER_RE.test(line))) {
    return dedupeNonTableBlock(block);
  }

  const outChunks: string[] = [];
  const proseBuf: string[] = [];
  let i = 0;

  const flushProse = () => {
    if (proseBuf.length > 0) {
      outChunks.push(dedupeNonTableBlock(proseBuf.join("\n")));
      proseBuf.length = 0;
    }
  };

  while (i < lines.length) {
    if (isTableStart(lines, i)) {
      flushProse();
      const tableStart = i;
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        i += 1;
      }
      const tableLines = lines.slice(tableStart, i);
      const seen = new Set<string>();
      const tableTags: string[] = [];
      for (const line of tableLines) {
        for (const match of line.matchAll(new RegExp(CITATION_TAG_RE.source, "gi"))) {
          const key = match[1].trim().toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            tableTags.push(match[0]);
          }
        }
      }
      outChunks.push(tableLines.map((line) => dedupeSegmentCitations(line, true)).join("\n"));
      if (tableTags.length > 0) {
        outChunks.push("");
        outChunks.push(tableTags.join(" "));
      }
    } else {
      proseBuf.push(lines[i]);
      i += 1;
    }
  }

  flushProse();
  return outChunks.join("\n");
}

function dedupeAnswerCitations(content: string): string {
  const normalized = content.replace(/\r\n/g, "\n");
  const fenceSegments = normalized.split(/(```[\s\S]*?```)/g);
  return fenceSegments
    .map((segment) => {
      if (!segment || (segment.startsWith("```") && segment.endsWith("```"))) {
        return segment;
      }
      const blocks = segment.split(/(\n\s*\n)/);
      return blocks
        .map((block, idx) => (idx % 2 === 1 ? block : dedupeBlockWithTables(block)))
        .join("");
    })
    .join("");
}

function renderKatexHtml(expr: string, displayMode: boolean): string {
  return katex.renderToString(expr.trim(), {
    displayMode,
    throwOnError: false,
    strict: "ignore",
    trust: false,
    maxSize: 10,
    maxExpand: 100,
  });
}

function renderInline(
  text: string,
  chunks?: RetrievedChunk[],
  contextText?: string
): ReactNode[] {
  const effectiveContext = contextText ?? text;
  const tokens = text.split(INLINE_REGEX);
  return tokens.map((token, idx) => {
    if (!token) return null;

    if (token.startsWith("`") && token.endsWith("`") && token.length >= 2) {
      return (
        <code
          key={idx}
          className="rounded-[var(--rb-r-xs)] border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 font-mono text-[0.85em] text-zinc-900 dark:border-white/[0.08] dark:bg-zinc-900 dark:text-zinc-200"
        >
          {token.slice(1, -1)}
        </code>
      );
    }

    if (token.startsWith("**") && token.endsWith("**") && token.length >= 4) {
      return (
        <strong key={idx} className="font-semibold text-zinc-950 dark:text-white">
          {renderInline(token.slice(2, -2), chunks, effectiveContext)}
        </strong>
      );
    }

    if (
      (token.startsWith("$") && token.endsWith("$") && token.length > 2) ||
      (token.startsWith("\\(") && token.endsWith("\\)") && token.length > 4)
    ) {
      const expr = token.startsWith("$") ? token.slice(1, -1) : token.slice(2, -2);
      return (
        <span
          key={idx}
          className="mx-0.5 inline-block align-middle text-zinc-900 dark:text-zinc-100"
          dangerouslySetInnerHTML={{ __html: renderKatexHtml(expr, false) }}
        />
      );
    }

    const citeMatch = token.match(CITE_TOKEN_RE);
    if (citeMatch) {
      const [, leadingWs, rawFilename, punct] = citeMatch;
      const filenames = splitCitedFilenames(rawFilename);
      const pillContext = effectiveContext.replace(CITATION_TAG_RE, "").trim() || effectiveContext;
      return (
        <Fragment key={idx}>
          {punct ?? ""}
          {filenames.map((filename, fileIdx) => (
            <CitationPill
              key={`${filename}-${fileIdx}`}
              filename={filename}
              chunks={chunks}
              contextText={pillContext}
              leadingSpace={fileIdx > 0 || Boolean(leadingWs || punct)}
            />
          ))}
        </Fragment>
      );
    }

    return <Fragment key={idx}>{token}</Fragment>;
  });
}

type BlockNode =
  | { kind: "code"; value: string }
  | { kind: "widget"; widgetType: WidgetFenceKind; data: Record<string, unknown> }
  | { kind: "widget_loading"; widgetType: string }
  | { kind: "math"; value: string }
  | { kind: "heading"; level: number; value: string }
  | { kind: "hr" }
  | { kind: "blockquote"; value: string }
  | { kind: "table"; headers: string[]; alignments: TableAlignment[]; rows: string[][] }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; items: string[] }
  | { kind: "paragraph"; value: string };

function parseMarkdownProseSegment(segment: string, blocks: BlockNode[]): void {
  const lines = segment.split("\n");
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Single-line $$...$$ or \[...\] display math
    if (
      (trimmed.startsWith("$$") && trimmed.endsWith("$$") && trimmed.length > 4) ||
      (trimmed.startsWith("\\[") && trimmed.endsWith("\\]") && trimmed.length > 4)
    ) {
      const expr = trimmed.slice(2, -2).trim();
      blocks.push({ kind: "math", value: expr });
      i += 1;
      continue;
    }

    // Multi-line $$ ... $$ or \[ ... \] display math
    if (trimmed.startsWith("$$") || trimmed.startsWith("\\[")) {
      const closeToken = trimmed.startsWith("$$") ? "$$" : "\\]";
      const firstPart = trimmed.slice(2).trim();
      const collected: string[] = firstPart ? [firstPart] : [];
      let j = i + 1;
      let closed = false;
      while (j < lines.length) {
        const lineTrim = lines[j].trim();
        if (lineTrim.endsWith(closeToken)) {
          const lastPart = lineTrim.slice(0, -closeToken.length).trim();
          if (lastPart) collected.push(lastPart);
          closed = true;
          j += 1;
          break;
        }
        collected.push(lines[j]);
        j += 1;
      }
      if (closed) {
        blocks.push({ kind: "math", value: collected.join("\n") });
        i = j;
        continue;
      }
    }

    // Heading (# / ## / ###)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({ kind: "heading", level: headingMatch[1].length, value: headingMatch[2] });
      i += 1;
      continue;
    }

    // Markdown table (header row + | :--- | divider + body rows)
    if (isTableStart(lines, i)) {
      const headers = parseTableCells(lines[i]);
      const alignments = parseTableAlignments(lines[i + 1]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length) {
        const rowTrim = lines[i].trim();
        if (!rowTrim || !rowTrim.includes("|") || TABLE_DIVIDER_RE.test(rowTrim)) {
          break;
        }
        rows.push(parseTableCells(lines[i]));
        i += 1;
      }
      blocks.push({ kind: "table", headers, alignments, rows });
      continue;
    }

    // Horizontal rule (--- / ***)
    if (/^(?:[-*_]\s*){3,}$/.test(trimmed)) {
      blocks.push({ kind: "hr" });
      i += 1;
      continue;
    }

    // Blockquote (> ...)
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ kind: "blockquote", value: quoteLines.join("\n") });
      continue;
    }

    // Unordered bullet list (- or * followed by space)
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ""));
        i += 1;
      }
      blocks.push({ kind: "ul", items });
      continue;
    }

    // Ordered list (1. 2. ...)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ kind: "ol", items });
      continue;
    }

    // Standard paragraph lines until next blank line or structural block start
    const paraLines: string[] = [];
    while (i < lines.length) {
      const t = lines[i].trim();
      if (
        !t ||
        t.startsWith("$$") ||
        t.startsWith("\\[") ||
        /^#{1,4}\s+/.test(t) ||
        /^(?:[-*_]\s*){3,}$/.test(t) ||
        /^>\s?/.test(t) ||
        isTableStart(lines, i) ||
        /^[-*]\s+/.test(t) ||
        /^\d+\.\s+/.test(t)
      ) {
        break;
      }
      paraLines.push(lines[i].trimEnd());
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ kind: "paragraph", value: paraLines.join("\n") });
    }
  }
}

function inferWidgetKindFromJson(data: Record<string, unknown>): WidgetFenceKind | null {
  if (Array.isArray(data.layers) || (Array.isArray(data.nodes) && Array.isArray(data.edges))) {
    return "diagram";
  }
  if (Array.isArray(data.inputs) && Array.isArray(data.outputs)) {
    return "calculator";
  }
  if (Array.isArray(data.series) && Array.isArray(data.labels)) {
    return "chart";
  }
  if (Array.isArray(data.phases)) {
    return "timeline";
  }
  if (Array.isArray(data.columns) && Array.isArray(data.rows)) {
    return "comparison";
  }
  if (Array.isArray(data.pros) || Array.isArray(data.cons)) {
    return "proscons";
  }
  if (Array.isArray(data.tabs)) {
    return "tabs";
  }
  if (Array.isArray(data.steps)) {
    return "steps";
  }
  if (Array.isArray(data.questions)) {
    return "quiz";
  }
  if (Array.isArray(data.cards)) {
    return "flashcards";
  }
  if (Array.isArray(data.columns) && !Array.isArray(data.rows)) {
    return "kanban";
  }
  if (Array.isArray(data.segments)) {
    return "radial";
  }
  if (Array.isArray(data.nodes) || data.root) {
    return "tree";
  }
  if (typeof data.severity === "string" && (typeof data.body === "string" || Array.isArray(data.highlights))) {
    return "callout";
  }
  if (Array.isArray(data.items) && data.items.length > 0) {
    const first = data.items[0];
    if (first && typeof first === "object") {
      if ("value" in first && ("delta" in first || "trend" in first || "spark" in first)) {
        return "kpi";
      }
      if ("question" in first && ("answer" in first || "content" in first)) {
        return "accordion";
      }
      if ("number" in first || "badge" in first) {
        return "cards";
      }
    }
    return "checklist";
  }
  return null;
}

function parseBlocks(text: string, isStreaming = false): BlockNode[] {
  const normalized = text.replace(/\r\n/g, "\n");
  const segments = normalized.split(/(```[\s\S]*?```)/g);
  const blocks: BlockNode[] = [];

  for (let segIdx = 0; segIdx < segments.length; segIdx += 1) {
    const segment = segments[segIdx];
    if (!segment) continue;

    if (segment.startsWith("```") && segment.endsWith("```")) {
      const rawInner = segment.slice(3, -3);
      const langMatch = rawInner.match(/^([a-zA-Z0-9_-]+)\s*:?\s*(?:\n|\s+(?=\{))([\s\S]*)$/);
      const lang = langMatch?.[1]?.toLowerCase() ?? "";
      const body = langMatch ? langMatch[2] : rawInner;

      if (WIDGET_FENCE_KINDS.has(lang)) {
        const parsedWidget = tryParseWidgetJson(body);
        if (parsedWidget) {
          blocks.push({
            kind: "widget",
            widgetType: lang as WidgetFenceKind,
            data: parsedWidget,
          });
          continue;
        }
      }

      if (!lang || lang === "json" || lang === "widget") {
        const parsedWidget = tryParseWidgetJson(body);
        const inferredKind = parsedWidget ? inferWidgetKindFromJson(parsedWidget) : null;
        if (parsedWidget && inferredKind) {
          blocks.push({
            kind: "widget",
            widgetType: inferredKind,
            data: parsedWidget,
          });
          continue;
        }
      }

      const inner = rawInner.replace(/^[a-zA-Z0-9_-]+\n/, "");
      blocks.push({ kind: "code", value: inner.trimEnd() });
      continue;
    }

    // While streaming, conceal incomplete widget JSON until its closing ``` fence arrives.
    if (isStreaming && segIdx === segments.length - 1) {
      const openFenceIdx = segment.indexOf("```");
      if (openFenceIdx !== -1) {
        const beforeFence = segment.slice(0, openFenceIdx);
        const tailFence = segment.slice(openFenceIdx + 3);
        const langMatch = tailFence.match(/^([a-zA-Z0-9_-]+)/);
        const lang = langMatch?.[1]?.toLowerCase() ?? "";
        const looksLikeJsonWidget =
          (!lang || lang === "json" || lang === "widget") &&
          /^\s*(?:json|widget)?\s*\n?\s*\{/i.test(tailFence);
        if (WIDGET_FENCE_KINDS.has(lang) || looksLikeJsonWidget) {
          if (beforeFence.trim()) {
            parseMarkdownProseSegment(beforeFence, blocks);
          }
          blocks.push({ kind: "widget_loading", widgetType: WIDGET_FENCE_KINDS.has(lang) ? lang : "diagram" });
          continue;
        }
      }
    }

    parseMarkdownProseSegment(segment, blocks);
  }

  return blocks;
}

function extractBlockPlainText(block: BlockNode): string {
  switch (block.kind) {
    case "heading":
    case "blockquote":
    case "paragraph":
    case "code":
    case "math":
      return block.value;
    case "ul":
    case "ol":
      return block.items.join(" ");
    case "table":
      return [...block.headers, ...block.rows.flat()].join(" ");
    case "widget":
      return typeof block.data.title === "string" ? block.data.title : "";
    case "widget_loading":
    case "hr":
      return "";
  }
}

export function FormattedAnswer({
  content,
  chunks,
  isStreaming = false,
}: FormattedAnswerProps) {
  const displayContent = dedupeAnswerCitations(content);
  const blocks = parseBlocks(displayContent, isStreaming);

  const getBlockContext = (blockIdx: number, rawText: string): string => {
    const stripped = rawText.replace(CITATION_TAG_RE, "").trim();
    if (stripped.length >= 24 || blockIdx === 0) return rawText;
    const prevText = extractBlockPlainText(blocks[blockIdx - 1]);
    return `${prevText} ${rawText}`.trim();
  };

  const renderedElements: ReactNode[] = blocks.map((block, blockIdx) => {
    const isLast = blockIdx === blocks.length - 1;

    if (block.kind === "widget") {
      return <GenerativeWidget key={blockIdx} kind={block.widgetType} data={block.data} />;
    }

    if (block.kind === "widget_loading") {
      return <WidgetLoadingCard key={blockIdx} kind={block.widgetType} />;
    }

    if (block.kind === "code") {
      return (
        <pre
          key={blockIdx}
          className="overflow-x-auto rounded-[var(--rb-r-sm)] border border-zinc-200 bg-zinc-50 p-3.5 font-mono text-xs text-zinc-900 dark:border-white/[0.08] dark:bg-[#111113] dark:text-zinc-200"
        >
          <code>
            {block.value}
            {isStreaming && isLast && <span className="rag-stream-cursor" />}
          </code>
        </pre>
      );
    }

    if (block.kind === "math") {
      return (
        <div
          key={blockIdx}
          className="overflow-x-auto rounded-[var(--rb-r-sm)] border border-zinc-200 bg-zinc-50 px-4 py-3 text-center text-zinc-900 dark:border-white/[0.08] dark:bg-[#111113] dark:text-zinc-100"
          dangerouslySetInnerHTML={{ __html: renderKatexHtml(block.value, true) }}
        />
      );
    }

    if (block.kind === "heading") {
      const sizeCls = block.level <= 2 ? "text-base font-semibold" : "text-sm font-semibold";
      return (
        <h4 key={blockIdx} className={`${sizeCls} text-zinc-950 dark:text-white`}>
          {renderInline(block.value, chunks, block.value)}
          {isStreaming && isLast && <span className="rag-stream-cursor" />}
        </h4>
      );
    }

    if (block.kind === "hr") {
      return <hr key={blockIdx} className="my-2 border-zinc-200 dark:border-white/[0.08]" />;
    }

    if (block.kind === "blockquote") {
      return (
        <blockquote
          key={blockIdx}
          className="border-l-2 border-zinc-300 pl-3 text-zinc-700 dark:border-white/20 dark:text-zinc-300"
        >
          <p className="whitespace-pre-wrap leading-relaxed">
            {renderInline(block.value, chunks, block.value)}
            {isStreaming && isLast && <span className="rag-stream-cursor" />}
          </p>
        </blockquote>
      );
    }

    if (block.kind === "table") {
      const colAlignClass = (colIdx: number) => {
        const align = block.alignments[colIdx];
        if (align === "center") return "text-center";
        if (align === "right") return "text-right";
        return "text-left";
      };

      return (
        <div
          key={blockIdx}
          className="overflow-x-auto rounded-[var(--rb-r-md)] border border-zinc-200 bg-white dark:border-white/[0.08] dark:bg-[#111113]"
        >
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="border-b border-zinc-200 bg-zinc-50/90 dark:border-white/[0.08] dark:bg-white/[0.04]">
              <tr>
                {block.headers.map((header, colIdx) => (
                  <th
                    key={colIdx}
                    className={`whitespace-nowrap px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-600 dark:text-zinc-400 ${colAlignClass(colIdx)}`}
                  >
                    {renderInline(header, chunks, header)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/80 dark:divide-white/[0.06]">
              {block.rows.map((row, rowIdx) => (
                <tr
                  key={rowIdx}
                  className="transition-colors hover:bg-zinc-50/70 dark:hover:bg-white/[0.02]"
                >
                  {block.headers.map((_, colIdx) => {
                    const cell = row[colIdx] ?? "";
                    const showCursor =
                      isStreaming &&
                      isLast &&
                      rowIdx === block.rows.length - 1 &&
                      colIdx === block.headers.length - 1;
                    return (
                      <td
                        key={colIdx}
                        className={`px-3.5 py-2.5 align-top text-zinc-800 dark:text-zinc-200 ${colAlignClass(colIdx)}`}
                      >
                        {cell ? renderInline(cell, chunks, row.join(" ")) : null}
                        {showCursor && <span className="rag-stream-cursor" />}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (block.kind === "ul") {
      const listContext = block.items.join(" ");
      return (
        <ul key={blockIdx} className="list-disc space-y-2 pl-5 text-zinc-800 dark:text-zinc-200">
          {block.items.map((item, itemIdx) => (
            <li key={itemIdx} className="leading-relaxed">
              {renderInline(item, chunks, itemIdx === block.items.length - 1 ? listContext : item)}
              {isStreaming && isLast && itemIdx === block.items.length - 1 && (
                <span className="rag-stream-cursor" />
              )}
            </li>
          ))}
        </ul>
      );
    }

    if (block.kind === "ol") {
      const listContext = block.items.join(" ");
      return (
        <ol key={blockIdx} className="list-decimal space-y-2 pl-5 text-zinc-800 dark:text-zinc-200">
          {block.items.map((item, itemIdx) => (
            <li key={itemIdx} className="leading-relaxed">
              {renderInline(item, chunks, itemIdx === block.items.length - 1 ? listContext : item)}
              {isStreaming && isLast && itemIdx === block.items.length - 1 && (
                <span className="rag-stream-cursor" />
              )}
            </li>
          ))}
        </ol>
      );
    }

    const paraContext = getBlockContext(blockIdx, block.value);
    return (
      <p key={blockIdx} className="whitespace-pre-wrap leading-relaxed text-zinc-800 dark:text-zinc-200">
        {renderInline(block.value, chunks, paraContext)}
        {isStreaming && isLast && <span className="rag-stream-cursor" />}
      </p>
    );
  });

  if (renderedElements.length === 0 && isStreaming) {
    return (
      <div className="text-sm leading-relaxed text-zinc-800 dark:text-zinc-200">
        <span className="rag-stream-cursor" />
      </div>
    );
  }

  return <div className="space-y-3 text-sm leading-relaxed">{renderedElements}</div>;
}
