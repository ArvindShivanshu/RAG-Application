import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  Maximize2,
  Minimize2,
  X,
} from "lucide-react";

import type { UiChatEntry } from "../types/rag";
import { FormattedAnswer } from "./FormattedAnswer";

interface ShareModalProps {
  open: boolean;
  chatTitle: string;
  messages: UiChatEntry[];
  initialMessageId?: string | null;
  onClose: () => void;
  onCreateShareUrl: (messageId?: string) => Promise<string | null>;
}

export function ShareModal({
  open,
  chatTitle,
  messages,
  initialMessageId = null,
  onClose,
  onCreateShareUrl,
}: ShareModalProps) {
  const cleanMessages = useMemo(
    () => messages.filter((m) => !m.isError && !m.isStreaming),
    [messages]
  );

  const latestAssistantId = useMemo(() => {
    for (let i = cleanMessages.length - 1; i >= 0; i -= 1) {
      if (cleanMessages[i].role === "assistant") return cleanMessages[i].id;
    }
    return null;
  }, [cleanMessages]);

  const targetMessageId = initialMessageId ?? latestAssistantId;
  const [scope, setScope] = useState<"response" | "conversation">(
    initialMessageId ? "response" : "conversation"
  );
  const [expanded, setExpanded] = useState(false);
  const [cachedUrls, setCachedUrls] = useState<{ response?: string; conversation?: string }>({});
  const [isCreating, setIsCreating] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setScope(initialMessageId ? "response" : "conversation");
    setExpanded(false);
    setCopied(false);
    setCachedUrls({});
  }, [open, initialMessageId]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  const previewMessages = useMemo(() => {
    if (scope === "conversation" || !targetMessageId) return cleanMessages;
    const idx = cleanMessages.findIndex((m) => m.id === targetMessageId);
    if (idx === -1) return cleanMessages;
    const target = cleanMessages[idx];
    const prevUser =
      idx > 0 && cleanMessages[idx - 1].role === "user" ? cleanMessages[idx - 1] : null;
    return prevUser ? [prevUser, target] : [target];
  }, [cleanMessages, scope, targetMessageId]);

  if (!open) return null;

  const ensureShareUrl = async (): Promise<string | null> => {
    const existing = cachedUrls[scope];
    if (existing) return existing;
    setIsCreating(true);
    try {
      const msgArg = scope === "response" && targetMessageId ? targetMessageId : undefined;
      const url = await onCreateShareUrl(msgArg);
      if (url) {
        setCachedUrls((prev) => ({ ...prev, [scope]: url }));
      }
      return url;
    } finally {
      setIsCreating(false);
    }
  };

  const handleCopyLink = async () => {
    const url = await ensureShareUrl();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleQuickShare = async (platform: "whatsapp" | "telegram" | "email" | "open") => {
    const url = await ensureShareUrl();
    if (!url) return;
    const title = chatTitle || "Shared RAG Chat";
    const shareText = `${title} — ${url}`;
    if (platform === "whatsapp") {
      window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, "_blank", "noopener");
    } else if (platform === "telegram") {
      window.open(
        `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`,
        "_blank",
        "noopener"
      );
    } else if (platform === "email") {
      window.location.href = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(shareText)}`;
    } else {
      window.open(url, "_blank", "noopener");
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Share conversation"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`flex w-full flex-col rounded-[var(--rb-r-2xl)] border border-zinc-200 bg-white shadow-2xl transition-all duration-200 dark:border-white/[0.12] dark:bg-[#16161a] ${
          expanded ? "max-w-2xl" : "max-w-lg"
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
          <h3 className="truncate text-base font-semibold tracking-tight text-zinc-950 dark:text-zinc-100">
            {chatTitle || "Share conversation"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable snapshot preview */}
        <div className="px-5">
          <div className="relative rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-50/70 dark:border-white/[0.09] dark:bg-[#0f0f12]">
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              title={expanded ? "Compact preview" : "Expand preview"}
              aria-label={expanded ? "Compact preview" : "Expand preview"}
              className="absolute top-2.5 right-2.5 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-zinc-200 bg-white/90 text-zinc-600 shadow-xs transition hover:bg-zinc-100 hover:text-zinc-950 dark:border-white/[0.12] dark:bg-zinc-800/90 dark:text-zinc-300 dark:hover:bg-zinc-700"
            >
              {expanded ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>

            <div
              className={`overflow-y-auto px-4 py-3.5 pr-11 text-sm ${
                expanded ? "max-h-[420px]" : "max-h-56"
              }`}
            >
              <div className="space-y-4">
                {previewMessages.map((msg) =>
                  msg.role === "user" ? (
                    <div
                      key={msg.id}
                      className="rounded-[var(--rb-r-md)] border border-zinc-200/80 bg-white px-3 py-2 text-xs font-medium text-zinc-800 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-zinc-200"
                    >
                      {msg.content}
                    </div>
                  ) : (
                    <div key={msg.id} className="text-xs sm:text-sm">
                      <FormattedAnswer content={msg.content} chunks={msg.chunks} />
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Scope switcher */}
        {initialMessageId && (
          <div className="mt-3.5 flex justify-center px-5">
            <div className="inline-flex rounded-full border border-zinc-200 bg-zinc-100 p-0.5 dark:border-white/[0.08] dark:bg-[#0f0f12]">
              <button
                type="button"
                onClick={() => {
                  setScope("response");
                  setCopied(false);
                }}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  scope === "response"
                    ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white"
                    : "text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
              >
                This response
              </button>
              <button
                type="button"
                onClick={() => {
                  setScope("conversation");
                  setCopied(false);
                }}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  scope === "conversation"
                    ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white"
                    : "text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
              >
                Entire conversation
              </button>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="mt-4 flex flex-col gap-3 border-t border-zinc-200/80 px-5 py-4 dark:border-white/[0.08]">
          <div className="flex items-start gap-2.5 text-xs">
            <Globe className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" />
            <div>
              <p className="font-medium text-zinc-900 dark:text-zinc-100">
                {scope === "response"
                  ? "Share a read-only link to this response"
                  : "Share a read-only link to this conversation"}
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                Anyone with the link can view this snapshot. Your Simplora Knowledge Base stays private.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isCreating}
              onClick={() => void handleQuickShare("whatsapp")}
              title="Share via WhatsApp"
              aria-label="Share via WhatsApp"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-600 transition hover:border-[#25D366]/60 hover:bg-[#25D366]/10 hover:text-[#25D366] disabled:opacity-50 dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-zinc-300 dark:hover:border-[#25D366]/60 dark:hover:bg-[#25D366]/15 dark:hover:text-[#25D366]"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
                <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.8 14.08c-.24.68-1.41 1.3-1.95 1.38-.5.07-1.13.1-1.83-.12-.42-.13-.96-.31-1.66-.61-2.92-1.26-4.83-4.2-4.98-4.4-.14-.19-1.19-1.58-1.19-3.02 0-1.44.75-2.14 1.02-2.43.27-.29.58-.36.78-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.83 2.02.9 2.17.07.15.12.32.02.51-.1.19-.15.32-.29.49-.15.17-.31.38-.44.51-.15.15-.3.31-.13.61.17.29.76 1.25 1.63 2.02 1.12.99 2.06 1.3 2.35 1.44.29.15.46.12.63-.07.17-.19.73-.85.92-1.14.19-.29.39-.24.66-.15.27.1 1.7.8 1.99.95.29.15.49.22.56.34.07.12.07.7-.17 1.38z" />
              </svg>
            </button>
            <button
              type="button"
              disabled={isCreating}
              onClick={() => void handleQuickShare("telegram")}
              title="Share via Telegram"
              aria-label="Share via Telegram"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-600 transition hover:border-[#229ED9]/60 hover:bg-[#229ED9]/10 hover:text-[#229ED9] disabled:opacity-50 dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-zinc-300 dark:hover:border-[#229ED9]/60 dark:hover:bg-[#229ED9]/15 dark:hover:text-[#229ED9]"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
                <path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
              </svg>
            </button>
            <button
              type="button"
              disabled={isCreating}
              onClick={() => void handleQuickShare("email")}
              title="Share via Email"
              aria-label="Share via Email"
              className="group flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-600 transition hover:border-[#EA4335]/50 hover:bg-[#EA4335]/10 disabled:opacity-50 dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-zinc-300 dark:hover:border-[#EA4335]/50 dark:hover:bg-[#EA4335]/15"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4 fill-current group-hover:hidden"
                aria-hidden="true"
              >
                <path d="M24 5.457v13.909c0 .904-.732 1.636-1.636 1.636h-3.819V11.73L12 16.64l-6.545-4.91v9.273H1.636A1.636 1.636 0 0 1 0 19.366V5.457c0-2.023 2.309-3.178 3.927-1.964L5.455 4.64 12 9.548l6.545-4.91 1.528-1.145C21.69 2.28 24 3.434 24 5.457z" />
              </svg>
              <svg
                viewBox="0 0 24 24"
                className="hidden h-4 w-4 group-hover:block"
                aria-hidden="true"
              >
                <path
                  fill="#4285F4"
                  d="M5.455 21.002H1.636A1.636 1.636 0 0 1 0 19.366V7.775l5.455 4.09v9.137z"
                />
                <path
                  fill="#34A853"
                  d="M18.545 21.002h3.819A1.636 1.636 0 0 0 24 19.366V7.775l-5.455 4.09v9.137z"
                />
                <path
                  fill="#FBBC05"
                  d="M18.545 11.865V4.638l1.528-1.145C21.69 2.28 24 3.434 24 5.457v2.318l-5.455 4.09z"
                />
                <path
                  fill="#EA4335"
                  d="M5.455 11.865V4.638L12 9.548l6.545-4.91v7.227L12 16.774l-6.545-4.909z"
                />
                <path
                  fill="#C5221F"
                  d="M0 7.775V5.457c0-2.023 2.309-3.178 3.927-1.964l1.528 1.145v7.227L0 7.775z"
                />
              </svg>
            </button>
            <button
              type="button"
              disabled={isCreating}
              onClick={() => void handleQuickShare("open")}
              title="Open shared link in new tab"
              aria-label="Open shared link"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-50 dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-zinc-300 dark:hover:bg-white/[0.1]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={isCreating}
              onClick={() => void handleCopyLink()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-zinc-950 px-4 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-60 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
            >
              {isCreating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Creating…</span>
                </>
              ) : copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  <span>Copied link</span>
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5" />
                  <span>Copy link</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
