import React from "react";
import { Check, ClipboardPaste, UploadCloud } from "lucide-react";

export type UploadAnimationPhase = "idle" | "uploading" | "completing" | "uploaded";

export interface UploadProgressState {
  filename: string;
  percent: number;
  phase: Exclude<UploadAnimationPhase, "idle">;
}

interface UploadDropPillProps {
  isDragging: boolean;
  progress: UploadProgressState | null;
  onClick: () => void;
  onPasteFromClipboard?: () => void;
  onDragOver: (event: React.DragEvent<HTMLDivElement>) => void;
  onDragLeave: (event: React.DragEvent<HTMLDivElement>) => void;
  onDrop: (event: React.DragEvent<HTMLDivElement>) => void;
}

function getExtensionBadge(filename: string): { label: string; colorClass: string } {
  const ext = filename.split(".").pop()?.toUpperCase() || "DOC";
  const label = ext.slice(0, 4);

  if (ext === "PDF") {
    return { label, colorClass: "bg-rose-600 text-white" };
  }
  if (ext === "CSV" || ext === "TSV" || ext === "XLSX") {
    return { label, colorClass: "bg-emerald-600 text-white" };
  }
  if (ext === "DOCX" || ext === "MD" || ext === "TXT") {
    return { label, colorClass: "bg-sky-600 text-white" };
  }
  if (ext === "PPTX") {
    return { label, colorClass: "bg-amber-600 text-white" };
  }
  return { label, colorClass: "bg-zinc-700 text-white dark:bg-zinc-600" };
}

function FileTypeBadge({ filename, className = "" }: { filename: string; className?: string }) {
  const { label, colorClass } = getExtensionBadge(filename);

  return (
    <div
      className={`relative flex h-7 w-6 shrink-0 flex-col items-center justify-end rounded-[5px] border border-zinc-200 bg-white pb-1 shadow-xs dark:border-white/15 dark:bg-zinc-800 ${className}`}
    >
      <span className="absolute top-0 right-0 h-2 w-2 rounded-bl-[3px] border-b border-l border-zinc-200 bg-zinc-100 dark:border-white/15 dark:bg-zinc-700" />
      <span className="mb-0.5 h-0.5 w-3 rounded-full bg-zinc-300 dark:bg-zinc-600" />
      <span
        className={`rounded-[2px] px-1 py-[1px] text-[6.5px] font-bold leading-none tracking-tight ${colorClass}`}
      >
        {label}
      </span>
    </div>
  );
}

export function UploadDropPill({
  isDragging,
  progress,
  onClick,
  onPasteFromClipboard,
  onDragOver,
  onDragLeave,
  onDrop,
}: UploadDropPillProps) {
  const phase: UploadAnimationPhase = progress?.phase ?? "idle";
  const percent = progress?.percent ?? 0;
  const filename = progress?.filename ?? "";
  const isGreen = phase === "completing" || phase === "uploaded";
  const isUploaded = phase === "uploaded";

  return (
    <div className="relative flex flex-col items-center pt-5">
      {/* Floating percentage readout or drag preview above the pill */}
      <div className="pointer-events-none absolute top-0 flex h-5 items-center justify-center">
        {phase === "uploading" && (
          <span className="font-mono text-[11px] font-semibold text-zinc-600 tabular-nums transition-opacity duration-200 dark:text-zinc-300">
            {percent}%
          </span>
        )}
        {phase === "idle" && isDragging && (
          <div className="upload-badge-hover">
            <FileTypeBadge filename="document.pdf" />
          </div>
        )}
        {isUploaded && (
          <div className="relative h-5 w-24">
            <span
              className="upload-bubble absolute right-1 bottom-0 h-2 w-2 rounded-full border border-emerald-500/50 bg-emerald-400/20"
              style={{ animationDelay: "40ms" }}
            />
            <span
              className="upload-bubble absolute right-4 bottom-0 h-1.5 w-1.5 rounded-full border border-emerald-400/60 bg-emerald-300/30"
              style={{ animationDelay: "160ms" }}
            />
            <span
              className="upload-bubble absolute -right-1 bottom-1 h-1.5 w-1.5 rounded-full bg-emerald-500/45"
              style={{ animationDelay: "260ms" }}
            />
          </div>
        )}
      </div>

      {/* Main morphing pill */}
      <div
        role="button"
        tabIndex={0}
        aria-label="Drop file to upload or click to browse"
        onClick={onClick}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onClick();
          }
        }}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={`group relative flex h-11 cursor-pointer items-center overflow-hidden rounded-full border transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isUploaded
            ? "w-[138px] justify-center border-emerald-500 bg-emerald-600 text-white shadow-[0_6px_20px_rgba(22,163,74,0.3)]"
            : isGreen
              ? "w-full justify-center border-emerald-500 bg-emerald-600 text-white shadow-[0_6px_20px_rgba(22,163,74,0.28)]"
              : isDragging
                ? "w-full scale-[1.02] border-zinc-900 bg-zinc-50 shadow-[0_6px_20px_rgba(0,0,0,0.08)] dark:border-white/45 dark:bg-zinc-900 dark:shadow-[0_6px_22px_rgba(0,0,0,0.45)]"
                : "w-full border-zinc-200/90 bg-white shadow-[0_3px_14px_rgba(0,0,0,0.05)] hover:border-zinc-300 hover:shadow-[0_5px_18px_rgba(0,0,0,0.08)] dark:border-white/[0.11] dark:bg-zinc-900/90 dark:shadow-[0_4px_16px_rgba(0,0,0,0.35)] dark:hover:border-white/25"
        }`}
      >
        {/* Left-to-right progress fill during upload */}
        {phase === "uploading" && (
          <div
            className="pointer-events-none absolute inset-y-0 left-0 bg-zinc-100/90 transition-[width] duration-300 ease-out dark:bg-white/[0.08]"
            style={{ width: `${Math.max(4, percent)}%` }}
          />
        )}

        {isUploaded ? (
          <div className="relative z-10 flex items-center gap-1.5 px-4 text-xs font-semibold tracking-tight text-white">
            <Check className="h-3.5 w-3.5 stroke-[2.5]" />
            <span>Uploaded</span>
          </div>
        ) : phase === "completing" ? (
          <div className="upload-cloud-pop relative z-10 flex items-center justify-center text-white">
            <UploadCloud className="h-4.5 w-4.5" />
          </div>
        ) : phase === "uploading" ? (
          <div className="relative z-10 flex w-full min-w-0 items-center gap-2.5 px-3">
            <div className="upload-badge-drop flex shrink-0 items-center">
              <FileTypeBadge filename={filename} />
            </div>
            <span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
              {filename}
            </span>
          </div>
        ) : (
          <div className="relative z-10 flex w-full min-w-0 items-center">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center border-r border-zinc-200/80 text-zinc-500 transition-colors group-hover:text-zinc-900 dark:border-white/[0.08] dark:text-zinc-400 dark:group-hover:text-zinc-100">
              <UploadCloud className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5" />
            </div>
            <span className="min-w-0 flex-1 truncate px-3 text-left text-xs font-medium text-zinc-700 dark:text-zinc-200">
              {isDragging ? "Drop to upload" : "Drop file to upload"}
            </span>
            {onPasteFromClipboard && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPasteFromClipboard();
                }}
                title="Paste copied file or text (Cmd/Ctrl+V)"
                aria-label="Paste copied file or text"
                className="mr-1.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-500 dark:hover:bg-white/[0.08] dark:hover:text-zinc-100"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
