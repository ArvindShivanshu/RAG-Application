import { Fragment, type ReactNode } from "react";
import katex from "katex";

interface FormattedAnswerProps {
  content: string;
  isStreaming?: boolean;
}

const INLINE_REGEX =
  /(`[^`]+`|\*\*[^*\n]+\*\*|\$(?![\s),.;:])[^$\n]*?(?<![\s\\])\$|\\\([^)\n]+\\\)|\s*\[[^\]\n]+\.(?:pdf|txt|md)\](?:\s*[.,;:])?)/gi;

function renderKatexHtml(expr: string, displayMode: boolean): string {
  return katex.renderToString(expr.trim(), {
    displayMode,
    throwOnError: false,
    strict: "ignore",
  });
}

function renderInline(text: string): ReactNode[] {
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
          {renderInline(token.slice(2, -2))}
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

    const citeMatch = token.match(/^(\s*)\[([^\]\n]+\.(?:pdf|txt|md))\](?:\s*([.,;:]))?$/i);
    if (citeMatch) {
      const [, leadingWs, filename, punct] = citeMatch;
      return (
        <Fragment key={idx}>
          {punct ?? ""}
          <span
            className={`${leadingWs || punct ? "ml-1.5" : ""} inline-flex items-center rounded-[var(--rb-r-xs)] border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 text-[11px] font-medium text-zinc-700 align-baseline dark:border-white/[0.08] dark:bg-zinc-900 dark:text-zinc-300`}
          >
            {filename}
          </span>
        </Fragment>
      );
    }

    return <Fragment key={idx}>{token}</Fragment>;
  });
}

type BlockNode =
  | { kind: "code"; value: string }
  | { kind: "math"; value: string }
  | { kind: "heading"; level: number; value: string }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; items: string[] }
  | { kind: "paragraph"; value: string };

function parseBlocks(text: string): BlockNode[] {
  const normalized = text.replace(/\r\n/g, "\n");
  const segments = normalized.split(/(```[\s\S]*?```)/g);
  const blocks: BlockNode[] = [];

  for (const segment of segments) {
    if (!segment) continue;

    if (segment.startsWith("```") && segment.endsWith("```")) {
      const inner = segment.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, "");
      blocks.push({ kind: "code", value: inner.trimEnd() });
      continue;
    }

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

  return blocks;
}

export function FormattedAnswer({ content, isStreaming = false }: FormattedAnswerProps) {
  const blocks = parseBlocks(content);
  const renderedElements: ReactNode[] = blocks.map((block, blockIdx) => {
    const isLast = blockIdx === blocks.length - 1;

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
          {renderInline(block.value)}
          {isStreaming && isLast && <span className="rag-stream-cursor" />}
        </h4>
      );
    }

    if (block.kind === "ul") {
      return (
        <ul key={blockIdx} className="list-disc space-y-2 pl-5 text-zinc-800 dark:text-zinc-200">
          {block.items.map((item, itemIdx) => (
            <li key={itemIdx} className="leading-relaxed">
              {renderInline(item)}
              {isStreaming && isLast && itemIdx === block.items.length - 1 && (
                <span className="rag-stream-cursor" />
              )}
            </li>
          ))}
        </ul>
      );
    }

    if (block.kind === "ol") {
      return (
        <ol key={blockIdx} className="list-decimal space-y-2 pl-5 text-zinc-800 dark:text-zinc-200">
          {block.items.map((item, itemIdx) => (
            <li key={itemIdx} className="leading-relaxed">
              {renderInline(item)}
              {isStreaming && isLast && itemIdx === block.items.length - 1 && (
                <span className="rag-stream-cursor" />
              )}
            </li>
          ))}
        </ol>
      );
    }

    return (
      <p key={blockIdx} className="whitespace-pre-wrap leading-relaxed text-zinc-800 dark:text-zinc-200">
        {renderInline(block.value)}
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
