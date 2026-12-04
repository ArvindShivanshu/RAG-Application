import { type ReactNode, useRef, useState } from "react";

interface BlurTextProps {
  text: string;
  className?: string;
  delayStepMs?: number;
}

/** Word-by-word blur-and-rise reveal for hero headings. */
export function BlurText({ text, className = "", delayStepMs = 55 }: BlurTextProps) {
  const words = text.split(" ");

  return (
    <span className={`inline-flex flex-wrap justify-center gap-x-[0.28em] ${className}`}>
      {words.map((word, idx) => (
        <span
          key={`${word}-${idx}`}
          className="rb-blur-word inline-block"
          style={{ animationDelay: `${idx * delayStepMs}ms` }}
        >
          {word}
        </span>
      ))}
    </span>
  );
}

interface ShinyTextProps {
  text: string;
  className?: string;
}

/** Subtle animated shimmer sweep for active loading/streaming status labels. */
export function ShinyText({ text, className = "" }: ShinyTextProps) {
  return <span className={`rb-shiny-text inline-block ${className}`}>{text}</span>;
}

interface SpotlightCardProps {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  disabled?: boolean;
}

/** Interactive container with a smooth cursor-tracking radial spotlight glow. */
export function SpotlightCard({
  children,
  className = "",
  onClick,
  disabled = false,
}: SpotlightCardProps) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number; visible: boolean }>({
    x: 0,
    y: 0,
    visible: false,
  });

  return (
    <button
      ref={ref}
      type="button"
      disabled={disabled}
      onClick={onClick}
      onMouseMove={(e) => {
        const el = ref.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        setPos({
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
          visible: true,
        });
      }}
      onMouseLeave={() => setPos((prev) => ({ ...prev, visible: false }))}
      className={`relative overflow-hidden ${className}`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          opacity: pos.visible ? 1 : 0,
          background: `radial-gradient(140px circle at ${pos.x}px ${pos.y}px, rgba(161,161,170,0.16), transparent 70%)`,
        }}
      />
      <span className="relative z-10 inline-flex items-center gap-1.5">{children}</span>
    </button>
  );
}
