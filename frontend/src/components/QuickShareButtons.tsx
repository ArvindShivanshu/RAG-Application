import { ExternalLink } from "lucide-react";

interface QuickShareButtonsProps {
  title: string;
  onGetUrl: () => Promise<string | null> | string | null;
  disabled?: boolean;
  showOpenButton?: boolean;
}

export function QuickShareButtons({
  title,
  onGetUrl,
  disabled = false,
  showOpenButton = false,
}: QuickShareButtonsProps) {
  const handleQuickShare = async (platform: "whatsapp" | "telegram" | "email" | "open") => {
    const url = await onGetUrl();
    if (!url) return;
    const safeTitle = title || "Simplora Chatbot";
    const shareText = `${safeTitle} — ${url}`;
    if (platform === "whatsapp") {
      window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, "_blank", "noopener");
    } else if (platform === "telegram") {
      window.open(
        `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(safeTitle)}`,
        "_blank",
        "noopener"
      );
    } else if (platform === "email") {
      window.location.href = `mailto:?subject=${encodeURIComponent(safeTitle)}&body=${encodeURIComponent(shareText)}`;
    } else {
      window.open(url, "_blank", "noopener");
    }
  };

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={disabled}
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
        disabled={disabled}
        onClick={() => void handleQuickShare("telegram")}
        title="Share via Telegram"
        aria-label="Share via Telegram"
        className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-600 transition hover:border-[#229ED9]/60 hover:bg-[#229ED9]/10 hover:text-[#229ED9] disabled:opacity-50 dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-zinc-300 dark:hover:border-[#229ED9]/60 dark:hover:bg-[#229ED9]/15 dark:hover:text-[#229ED9]"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69.01-.03.01-.14-.05-.2-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.74-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .38z"
          />
        </svg>
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => void handleQuickShare("email")}
        title="Share via Email"
        aria-label="Share via Email"
        className="group flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-600 transition hover:border-[#EA4335]/50 hover:bg-[#EA4335]/10 disabled:opacity-50 dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-zinc-300 dark:hover:border-[#EA4335]/50 dark:hover:bg-[#EA4335]/15"
      >
        <svg
          viewBox="-2 -2 28 28"
          className="h-4 w-4 fill-current group-hover:hidden"
          aria-hidden="true"
        >
          <path d="M5.455 21.002H1.636A1.636 1.636 0 0 1 0 19.366V7.775l5.455 4.09v9.137z" opacity="0.85" />
          <path d="M18.545 21.002h3.819A1.636 1.636 0 0 0 24 19.366V7.775l-5.455 4.09v9.137z" opacity="0.85" />
          <path d="M18.545 11.865V4.638l1.528-1.145C21.69 2.28 24 3.434 24 5.457v2.318l-5.455 4.09z" opacity="0.65" />
          <path d="M5.455 11.865V4.638L12 9.548l6.545-4.91v7.227L12 16.774l-6.545-4.909z" />
          <path d="M0 7.775V5.457c0-2.023 2.309-3.178 3.927-1.964l1.528 1.145v7.227L0 7.775z" opacity="0.65" />
        </svg>
        <svg viewBox="-2 -2 28 28" className="hidden h-4 w-4 group-hover:block" aria-hidden="true">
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
      {showOpenButton && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => void handleQuickShare("open")}
          title="Open shared link in new tab"
          aria-label="Open shared link"
          className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-50 dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-zinc-300 dark:hover:bg-white/[0.1]"
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
