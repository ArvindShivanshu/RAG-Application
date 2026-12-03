import { Fragment } from "react";

interface FormattedAnswerProps {
  content: string;
}

function renderInline(text: string) {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith("`") && token.endsWith("`") && token.length >= 2) {
      return (
        <code
          key={idx}
          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.85em] text-slate-800"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    if (token.startsWith("**") && token.endsWith("**") && token.length >= 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {token.slice(2, -2)}
        </strong>
      );
    }
    return <Fragment key={idx}>{token}</Fragment>;
  });
}

export function FormattedAnswer({ content }: FormattedAnswerProps) {
  const segments = content.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-slate-800">
      {segments.map((segment, segIdx) => {
        if (segment.startsWith("```") && segment.endsWith("```")) {
          const inner = segment.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, "");
          return (
            <pre
              key={segIdx}
              className="overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-xs text-slate-100"
            >
              <code>{inner.trimEnd()}</code>
            </pre>
          );
        }

        const blocks = segment
          .split(/\n{2,}/)
          .map((block) => block.trim())
          .filter(Boolean);

        return blocks.map((block, blockIdx) => {
          const lines = block.split("\n").map((line) => line.trimEnd());
          const isBulletList = lines.every((line) => /^[-*]\s+/.test(line.trim()));
          if (isBulletList) {
            return (
              <ul key={`${segIdx}-${blockIdx}`} className="list-disc space-y-1 pl-5">
                {lines.map((line, lineIdx) => (
                  <li key={lineIdx}>{renderInline(line.trim().replace(/^[-*]\s+/, ""))}</li>
                ))}
              </ul>
            );
          }

          const isOrderedList = lines.every((line) => /^\d+\.\s+/.test(line.trim()));
          if (isOrderedList) {
            return (
              <ol key={`${segIdx}-${blockIdx}`} className="list-decimal space-y-1 pl-5">
                {lines.map((line, lineIdx) => (
                  <li key={lineIdx}>{renderInline(line.trim().replace(/^\d+\.\s+/, ""))}</li>
                ))}
              </ol>
            );
          }

          return (
            <p key={`${segIdx}-${blockIdx}`} className="whitespace-pre-wrap">
              {renderInline(block)}
            </p>
          );
        });
      })}
    </div>
  );
}
