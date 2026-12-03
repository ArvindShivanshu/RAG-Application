import { Fragment, type ReactNode } from "react";

interface FormattedAnswerProps {
  content: string;
  isStreaming?: boolean;
}

function renderInline(text: string) {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]\n]+\.(?:pdf|txt|md)\])/gi);
  return tokens.map((token, idx) => {
    if (token.startsWith("`") && token.endsWith("`") && token.length >= 2) {
      return (
        <code
          key={idx}
          className="rounded-md border border-white/10 bg-slate-900/90 px-1.5 py-0.5 font-mono text-[0.85em] text-sky-300"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    if (token.startsWith("**") && token.endsWith("**") && token.length >= 4) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (/^\[[^\]\n]+\.(?:pdf|txt|md)\]$/i.test(token)) {
      return (
        <span
          key={idx}
          className="mx-0.5 inline-flex items-center rounded-md border border-indigo-400/25 bg-indigo-500/15 px-1.5 py-0.5 text-[0.8em] font-medium text-indigo-200"
        >
          {token.slice(1, -1)}
        </span>
      );
    }
    return <Fragment key={idx}>{token}</Fragment>;
  });
}

export function FormattedAnswer({ content, isStreaming = false }: FormattedAnswerProps) {
  const segments = content.split(/(```[\s\S]*?```)/g);
  const renderedElements: ReactNode[] = [];

  segments.forEach((segment, segIdx) => {
    const isLastSegment = segIdx === segments.length - 1;

    if (segment.startsWith("```") && segment.endsWith("```")) {
      const inner = segment.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, "");
      renderedElements.push(
        <pre
          key={segIdx}
          className="overflow-x-auto rounded-xl border border-white/10 bg-slate-950/90 p-3.5 font-mono text-xs text-slate-200"
        >
          <code>
            {inner.trimEnd()}
            {isStreaming && isLastSegment && <span className="rag-stream-cursor" />}
          </code>
        </pre>
      );
      return;
    }

    const blocks = segment
      .split(/\n{2,}/)
      .map((block) => block.trim())
      .filter(Boolean);

    blocks.forEach((block, blockIdx) => {
      const isLastBlock = isLastSegment && blockIdx === blocks.length - 1;
      const lines = block.split("\n").map((line) => line.trimEnd());

      const isBulletList = lines.every((line) => /^[-*]\s+/.test(line.trim()));
      if (isBulletList) {
        renderedElements.push(
          <ul key={`${segIdx}-${blockIdx}`} className="list-disc space-y-1.5 pl-5 text-slate-200">
            {lines.map((line, lineIdx) => (
              <li key={lineIdx}>
                {renderInline(line.trim().replace(/^[-*]\s+/, ""))}
                {isStreaming && isLastBlock && lineIdx === lines.length - 1 && (
                  <span className="rag-stream-cursor" />
                )}
              </li>
            ))}
          </ul>
        );
        return;
      }

      const isOrderedList = lines.every((line) => /^\d+\.\s+/.test(line.trim()));
      if (isOrderedList) {
        renderedElements.push(
          <ol
            key={`${segIdx}-${blockIdx}`}
            className="list-decimal space-y-1.5 pl-5 text-slate-200"
          >
            {lines.map((line, lineIdx) => (
              <li key={lineIdx}>
                {renderInline(line.trim().replace(/^\d+\.\s+/, ""))}
                {isStreaming && isLastBlock && lineIdx === lines.length - 1 && (
                  <span className="rag-stream-cursor" />
                )}
              </li>
            ))}
          </ol>
        );
        return;
      }

      renderedElements.push(
        <p key={`${segIdx}-${blockIdx}`} className="whitespace-pre-wrap text-slate-200">
          {renderInline(block)}
          {isStreaming && isLastBlock && <span className="rag-stream-cursor" />}
        </p>
      );
    });
  });

  if (renderedElements.length === 0 && isStreaming) {
    return (
      <div className="text-sm leading-relaxed text-slate-200">
        <span className="rag-stream-cursor" />
      </div>
    );
  }

  return <div className="space-y-3 text-sm leading-relaxed">{renderedElements}</div>;
}
