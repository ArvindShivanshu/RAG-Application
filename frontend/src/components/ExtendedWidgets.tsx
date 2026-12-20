import { useId, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FolderTree,
  HelpCircle,
  Info,
  Kanban,
  Layers,
  Minus,
  PieChart,
  RotateCcw,
  Scale,
  ShieldAlert,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  XCircle,
} from "lucide-react";

import { ACCENT_CLASSES, renderWidgetIcon, resolveWidgetAccent } from "./GenerativeWidgets";

function stripLeadingIndex(text: string): string {
  return text.replace(/^\s*\d+[.):\-]\s*/, "").trim();
}

// ---------- 7. KPI Scoreboard Widget ----------

interface KpiItem {
  label: string;
  value: string;
  delta?: string;
  trend?: "up" | "down" | "flat";
  sublabel?: string;
  icon?: string;
  spark?: number[];
}

export function KpiWidget({ data }: { data: Record<string, unknown> }) {
  const gradPrefix = useId().replace(/:/g, "");
  const title = typeof data.title === "string" ? data.title : "Key Metrics";
  const subtitle = typeof data.subtitle === "string" ? data.subtitle : null;
  const accent = resolveWidgetAccent(
    typeof data.accent === "string" ? data.accent : undefined,
    `${title} ${subtitle ?? ""}`
  );
  const theme = ACCENT_CLASSES[accent];

  const items: KpiItem[] = useMemo(() => {
    if (!Array.isArray(data.items)) return [];
    return data.items
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
      .map((x) => ({
        label: String(x.label ?? "Metric"),
        value: String(x.value ?? "—"),
        delta: typeof x.delta === "string" ? x.delta : undefined,
        trend:
          x.trend === "up" || x.trend === "down" || x.trend === "flat" ? x.trend : undefined,
        sublabel: typeof x.sublabel === "string" ? x.sublabel : undefined,
        icon: typeof x.icon === "string" ? x.icon : undefined,
        spark: Array.isArray(x.spark)
          ? x.spark.map((n) => Number(n)).filter((n) => Number.isFinite(n))
          : undefined,
      }));
  }, [data.items]);

  if (items.length === 0) return null;

  const gridCols =
    items.length === 1
      ? "grid-cols-1"
      : items.length === 2 || items.length === 4
        ? "grid-cols-1 sm:grid-cols-2"
        : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3";

  return (
    <div className="rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/[0.10] dark:bg-[#141417]">
      <div className="mb-3.5 flex items-center gap-2.5">
        <span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${theme.softBg} ${theme.text}`}>
          <Sparkles className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0">
          <h4 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">{title}</h4>
          {subtitle && <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{subtitle}</p>}
        </div>
      </div>

      <div className={`grid gap-2.5 ${gridCols}`}>
        {items.map((item, idx) => {
          const spark = item.spark && item.spark.length >= 2 ? item.spark : null;
          const minS = spark ? Math.min(...spark) : 0;
          const maxS = spark ? Math.max(...spark) : 1;
          const spanS = maxS - minS || 1;
          const coords = spark
            ? spark.map((v, i) => ({
                x: (i / (spark.length - 1)) * 68,
                y: 20 - ((v - minS) / spanS) * 15,
              }))
            : [];
          const points = coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
          const areaPoints =
            coords.length >= 2
              ? `0,22 ${points} ${coords[coords.length - 1].x.toFixed(1)},22`
              : "";
          const gradId = `${gradPrefix}-kpi-${idx}`;

          return (
            <div
              key={idx}
              className="flex flex-col justify-between rounded-[var(--rb-r-md)] border border-zinc-200/90 bg-white p-3.5 transition hover:border-zinc-300 dark:border-white/[0.08] dark:bg-white/[0.03] dark:hover:border-white/[0.16]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  {item.label}
                </span>
                <span className="text-zinc-400 dark:text-zinc-500">
                  {renderWidgetIcon(item.icon, "h-3.5 w-3.5")}
                </span>
              </div>

              <div className="mt-2.5 flex items-end justify-between gap-2">
                <span className="text-xl font-semibold tracking-tight text-zinc-950 tabular-nums dark:text-white">
                  {item.value}
                </span>
                {spark && (
                  <svg width="68" height="22" viewBox="0 0 68 22" className="shrink-0 overflow-visible">
                    <defs>
                      <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={theme.bar} stopOpacity="0.28" />
                        <stop offset="100%" stopColor={theme.bar} stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <polygon fill={`url(#${gradId})`} points={areaPoints} />
                    <polyline
                      fill="none"
                      stroke={theme.bar}
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={points}
                    />
                    <circle
                      cx={coords[coords.length - 1].x}
                      cy={coords[coords.length - 1].y}
                      r="2.2"
                      fill={theme.bar}
                    />
                  </svg>
                )}
              </div>

              {(item.delta || item.sublabel) && (
                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-zinc-100 pt-2 text-[11px] dark:border-white/[0.06]">
                  {item.delta && (
                    <span
                      className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-medium ${
                        item.trend === "up"
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                          : item.trend === "down"
                            ? "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                            : "bg-zinc-100 text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300"
                      }`}
                    >
                      {item.trend === "up" && <ArrowUpRight className="h-3 w-3" />}
                      {item.trend === "down" && <ArrowDownRight className="h-3 w-3" />}
                      {item.trend === "flat" && <Minus className="h-3 w-3" />}
                      {item.delta}
                    </span>
                  )}
                  {item.sublabel && (
                    <span className="truncate text-zinc-500 dark:text-zinc-400">{item.sublabel}</span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- 8. Interactive Comparison Matrix Widget ----------

interface ComparisonRow {
  feature: string;
  values: string[];
}

function renderCellValue(val: string) {
  const lower = val.trim().toLowerCase();
  if (lower === "yes" || lower === "true" || lower === "supported" || lower === "✓") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
        <Check className="h-3 w-3" />
        {val === "✓" ? "Yes" : val}
      </span>
    );
  }
  if (lower === "no" || lower === "false" || lower === "unsupported" || lower === "✗" || lower === "—") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-500 dark:bg-white/[0.06] dark:text-zinc-400">
        {val}
      </span>
    );
  }
  return val;
}

export function ComparisonWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : "Side-by-Side Comparison";
  const columns = Array.isArray(data.columns) ? data.columns.map((c) => String(c)) : [];
  const highlightCol = typeof data.highlightColumn === "number" ? data.highlightColumn : -1;
  const rows: ComparisonRow[] = useMemo(() => {
    if (!Array.isArray(data.rows)) return [];
    return data.rows
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
      .map((r) => ({
        feature: String(r.feature ?? r.label ?? "Criteria"),
        values: Array.isArray(r.values) ? r.values.map((v) => String(v)) : [],
      }));
  }, [data.rows]);

  const [diffOnly, setDiffOnly] = useState(false);

  if (columns.length === 0 || rows.length === 0) return null;

  const visibleRows = diffOnly
    ? rows.filter((row) => new Set(row.values.map((v) => v.trim().toLowerCase())).size > 1)
    : rows;

  return (
    <div className="rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/[0.10] dark:bg-[#141417]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />
          <h4 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">{title}</h4>
        </div>
        <button
          type="button"
          onClick={() => setDiffOnly((prev) => !prev)}
          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
            diffOnly
              ? "border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-950"
              : "border-zinc-200 bg-white text-zinc-600 hover:text-zinc-950 dark:border-white/[0.10] dark:bg-white/[0.04] dark:text-zinc-300"
          }`}
        >
          {diffOnly ? "Showing differences" : "Differences only"}
        </button>
      </div>

      <div className="overflow-x-auto rounded-[var(--rb-r-md)] border border-zinc-200 bg-white dark:border-white/[0.08] dark:bg-[#0f0f12]">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50/80 dark:border-white/[0.08] dark:bg-white/[0.03]">
              <th className="px-3.5 py-2.5 font-semibold text-zinc-500 dark:text-zinc-400">
                Criteria
              </th>
              {columns.map((col, colIdx) => (
                <th
                  key={colIdx}
                  className={`px-3.5 py-2.5 font-semibold ${
                    colIdx === highlightCol
                      ? "bg-indigo-50/70 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300"
                      : "text-zinc-900 dark:text-zinc-100"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {col}
                    {colIdx === highlightCol && (
                      <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-white dark:bg-indigo-500">
                        Recommended
                      </span>
                    )}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
            {visibleRows.map((row, rIdx) => (
              <tr key={rIdx} className="transition-colors hover:bg-zinc-50/70 dark:hover:bg-white/[0.02]">
                <td className="px-3.5 py-2.5 font-medium text-zinc-800 dark:text-zinc-200">
                  {row.feature}
                </td>
                {columns.map((_, cIdx) => (
                  <td
                    key={cIdx}
                    className={`px-3.5 py-2.5 text-zinc-600 dark:text-zinc-300 ${
                      cIdx === highlightCol ? "bg-indigo-50/30 dark:bg-indigo-500/[0.04]" : ""
                    }`}
                  >
                    {renderCellValue(row.values[cIdx] ?? "—")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- 9. Interactive Pros & Cons Widget ----------

interface TradeOffItem {
  text: string;
  detail?: string;
  impact?: string;
}

export function ProsConsWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : "Pros & Cons Analysis";
  const [filter, setFilter] = useState<"all" | "pros" | "cons">("all");

  const normalizeList = (raw: unknown): TradeOffItem[] => {
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item) => {
        if (typeof item === "string") return { text: item };
        if (item && typeof item === "object") {
          const rec = item as Record<string, unknown>;
          return {
            text: String(rec.text ?? rec.title ?? ""),
            detail: typeof rec.detail === "string" ? rec.detail : undefined,
            impact: typeof rec.impact === "string" ? rec.impact : undefined,
          };
        }
        return { text: String(item) };
      })
      .filter((x) => x.text.trim().length > 0);
  };

  const pros = normalizeList(data.pros);
  const cons = normalizeList(data.cons);
  if (pros.length === 0 && cons.length === 0) return null;

  const total = pros.length + cons.length;
  const prosPct = total > 0 ? Math.round((pros.length / total) * 100) : 50;

  return (
    <div className="rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/[0.10] dark:bg-[#141417]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">{title}</h4>
        <div className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5 text-[11px] dark:border-white/[0.10] dark:bg-white/[0.04]">
          {(["all", "pros", "cons"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`rounded-md px-2.5 py-0.5 font-medium transition ${
                filter === tab
                  ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                  : "text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
              }`}
            >
              {tab === "all" ? `All (${total})` : tab === "pros" ? `Pros (${pros.length})` : `Cons (${cons.length})`}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-3 flex h-1.5 w-full overflow-hidden rounded-full bg-rose-500/25">
        <div
          className="h-full bg-emerald-500 transition-all duration-300"
          style={{ width: `${prosPct}%` }}
        />
      </div>

      <div className={`grid gap-3 ${filter === "all" ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"}`}>
        {(filter === "all" || filter === "pros") && (
          <div className="space-y-2 rounded-[var(--rb-r-md)] border border-emerald-200/80 bg-emerald-50/40 p-3 dark:border-emerald-500/20 dark:bg-emerald-500/[0.05]">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <ThumbsUp className="h-3.5 w-3.5" />
              <span>Strengths & Advantages</span>
            </div>
            <ul className="space-y-2">
              {pros.map((item, i) => (
                <li key={i} className="rounded-md border border-emerald-200/50 bg-white px-3 py-2 text-xs dark:border-white/[0.06] dark:bg-white/[0.04]">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">{item.text}</span>
                    {item.impact && (
                      <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                        {item.impact}
                      </span>
                    )}
                  </div>
                  {item.detail && <p className="mt-1 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">{item.detail}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {(filter === "all" || filter === "cons") && (
          <div className="space-y-2 rounded-[var(--rb-r-md)] border border-rose-200/80 bg-rose-50/40 p-3 dark:border-rose-500/20 dark:bg-rose-500/[0.05]">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
              <ThumbsDown className="h-3.5 w-3.5" />
              <span>Risks & Trade-offs</span>
            </div>
            <ul className="space-y-2">
              {cons.map((item, i) => (
                <li key={i} className="rounded-md border border-rose-200/50 bg-white px-3 py-2 text-xs dark:border-white/[0.06] dark:bg-white/[0.04]">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">{item.text}</span>
                    {item.impact && (
                      <span className="shrink-0 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-medium text-rose-800 dark:bg-rose-500/20 dark:text-rose-300">
                        {item.impact}
                      </span>
                    )}
                  </div>
                  {item.detail && <p className="mt-1 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">{item.detail}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- 10. Interactive FAQ / Accordion Widget ----------

interface AccordionItem {
  question: string;
  answer: string;
  tag?: string;
}

export function AccordionWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : "Detailed Breakdown";
  const items: AccordionItem[] = useMemo(() => {
    if (!Array.isArray(data.items)) return [];
    return data.items
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
      .map((x) => ({
        question: String(x.question ?? x.title ?? "Section"),
        answer: String(x.answer ?? x.content ?? x.description ?? ""),
        tag: typeof x.tag === "string" ? x.tag : undefined,
      }));
  }, [data.items]);

  const [openIndices, setOpenIndices] = useState<Record<number, boolean>>({ 0: true });

  if (items.length === 0) return null;

  const allOpen = items.every((_, idx) => Boolean(openIndices[idx]));
  const toggleAll = () => {
    if (allOpen) {
      setOpenIndices({});
    } else {
      const next: Record<number, boolean> = {};
      items.forEach((_, idx) => {
        next[idx] = true;
      });
      setOpenIndices(next);
    }
  };

  return (
    <div className="rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/[0.10] dark:bg-[#141417]">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HelpCircle className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />
          <h4 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">{title}</h4>
        </div>
        <button
          type="button"
          onClick={toggleAll}
          className="text-[11px] font-medium text-zinc-500 transition hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
        >
          {allOpen ? "Collapse all" : "Expand all"}
        </button>
      </div>

      <div className="space-y-1.5">
        {items.map((item, idx) => {
          const isOpen = Boolean(openIndices[idx]);
          return (
            <div
              key={idx}
              className={`overflow-hidden rounded-[var(--rb-r-md)] border transition ${
                isOpen
                  ? "border-zinc-300 bg-white dark:border-white/[0.16] dark:bg-white/[0.04]"
                  : "border-zinc-200 bg-white dark:border-white/[0.08] dark:bg-white/[0.02]"
              }`}
            >
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenIndices((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                className="flex w-full items-start justify-between gap-3 px-3.5 py-2.5 text-left text-xs font-medium text-zinc-900 transition hover:bg-zinc-50 dark:text-zinc-100 dark:hover:bg-white/[0.03]"
              >
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="leading-snug">{item.question}</span>
                  {item.tag && (
                    <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-600 dark:bg-white/[0.08] dark:text-zinc-300">
                      {item.tag}
                    </span>
                  )}
                </span>
                <ChevronDown
                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform duration-200 ${
                    isOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
              {isOpen && (
                <div className="border-t border-zinc-100 px-3.5 py-2.5 text-xs leading-relaxed text-zinc-600 dark:border-white/[0.06] dark:text-zinc-300">
                  {item.answer}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- 11. Interactive Multi-Tab Switcher Widget ----------

interface TabItem {
  label: string;
  summary: string;
  bullets?: string[];
  badge?: string;
}

export function TabsWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : null;
  const tabs: TabItem[] = useMemo(() => {
    if (!Array.isArray(data.tabs)) return [];
    return data.tabs
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
      .map((x, idx) => ({
        label: String(x.label ?? `Tab ${idx + 1}`),
        summary: String(x.summary ?? x.content ?? ""),
        bullets: Array.isArray(x.bullets) ? x.bullets.map((b) => String(b)) : undefined,
        badge: typeof x.badge === "string" ? x.badge : undefined,
      }));
  }, [data.tabs]);

  const [activeIdx, setActiveIdx] = useState(0);

  if (tabs.length === 0) return null;
  const active = tabs[Math.min(activeIdx, tabs.length - 1)];

  return (
    <div className="rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/[0.10] dark:bg-[#141417]">
      {title && (
        <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
          <Layers className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />
          <span>{title}</span>
        </div>
      )}

      <div className="inline-flex flex-wrap gap-1 rounded-[var(--rb-r-md)] border border-zinc-200 bg-zinc-100/80 p-1 dark:border-white/[0.08] dark:bg-white/[0.04]">
        {tabs.map((tab, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => setActiveIdx(idx)}
            className={`rounded-[var(--rb-r-sm)] px-3 py-1 text-xs font-medium transition ${
              idx === activeIdx
                ? "bg-white text-zinc-950 shadow-2xs dark:bg-white dark:text-zinc-950"
                : "text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="mt-3 rounded-[var(--rb-r-md)] border border-zinc-200 bg-white p-3.5 dark:border-white/[0.08] dark:bg-white/[0.03]">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="flex-1 text-xs leading-relaxed text-zinc-700 dark:text-zinc-200">{active.summary}</p>
          {active.badge && (
            <span className="shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
              {active.badge}
            </span>
          )}
        </div>
        {active.bullets && active.bullets.length > 0 && (
          <ul className="mt-3 space-y-1.5 border-t border-zinc-100 pt-2.5 dark:border-white/[0.06]">
            {active.bullets.map((b, i) => (
              <li key={i} className="flex items-start gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                <ArrowRight className="mt-0.5 h-3 w-3 shrink-0 text-zinc-400" />
                <span>{b}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// ---------- 12. Interactive Step-by-Step Playbook / Runbook Widget ----------

interface StepItem {
  title: string;
  description: string;
  command?: string;
}

export function StepsWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : "Step-by-Step Playbook";
  const steps: StepItem[] = useMemo(() => {
    if (!Array.isArray(data.steps)) return [];
    return data.steps
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
      .map((x, idx) => ({
        title: stripLeadingIndex(String(x.title ?? `Step ${idx + 1}`)) || `Step ${idx + 1}`,
        description: String(x.description ?? x.detail ?? ""),
        command: typeof x.command === "string" ? x.command : undefined,
      }));
  }, [data.steps]);

  const [currentStep, setCurrentStep] = useState(0);
  const [copiedStep, setCopiedStep] = useState<number | null>(null);

  if (steps.length === 0) return null;
  const active = steps[Math.min(currentStep, steps.length - 1)];
  const progressPct = Math.round(((currentStep + 1) / steps.length) * 100);

  const handleCopy = async (text: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedStep(idx);
      window.setTimeout(() => setCopiedStep(null), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/[0.10] dark:bg-[#141417]">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h4 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">{title}</h4>
        <span className="rounded-full bg-zinc-200/70 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-700 dark:bg-white/[0.08] dark:text-zinc-300">
          Step {currentStep + 1} / {steps.length}
        </span>
      </div>

      {/* Smooth progress bar */}
      <div className="mb-3 h-1 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-white/[0.08]">
        <div
          className="h-full rounded-full bg-emerald-500 transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Wrapping step pills (no horizontal clipping or scrollbar) */}
      <div className="mb-3 flex flex-wrap gap-1.5">
        {steps.map((s, idx) => {
          const isCurrent = idx === currentStep;
          const isDone = idx < currentStep;
          return (
            <button
              key={idx}
              type="button"
              onClick={() => setCurrentStep(idx)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                isCurrent
                  ? "border-zinc-950 bg-zinc-950 text-white shadow-2xs dark:border-white dark:bg-white dark:text-zinc-950"
                  : isDone
                    ? "border-emerald-300/80 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                    : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-950 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-zinc-400 dark:hover:text-zinc-200"
              }`}
            >
              <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-black/10 font-mono text-[10px] dark:bg-white/10">
                {isDone ? <Check className="h-2.5 w-2.5" /> : idx + 1}
              </span>
              <span className="text-left leading-tight">{s.title}</span>
            </button>
          );
        })}
      </div>

      <div className="rounded-[var(--rb-r-md)] border border-zinc-200 bg-white p-3.5 dark:border-white/[0.08] dark:bg-white/[0.03]">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-900 font-mono text-[11px] font-semibold text-white dark:bg-white dark:text-zinc-950">
            {currentStep + 1}
          </span>
          <h5 className="text-[13px] font-semibold text-zinc-950 dark:text-white">{active.title}</h5>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
          {active.description}
        </p>
        {active.command && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-[var(--rb-r-sm)] border border-zinc-200 bg-zinc-950 px-3 py-2 font-mono text-[11.5px] text-zinc-100 dark:border-white/[0.10] dark:bg-[#09090b]">
            <code className="overflow-x-auto bg-transparent p-0 text-inherit">{active.command}</code>
            <button
              type="button"
              onClick={() => void handleCopy(active.command!, currentStep)}
              className="shrink-0 rounded p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
              aria-label="Copy command"
              title="Copy command"
            >
              {copiedStep === currentStep ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        )}
      </div>

      <div className="mt-3 flex items-center justify-between">
        <button
          type="button"
          disabled={currentStep === 0}
          onClick={() => setCurrentStep((p) => Math.max(0, p - 1))}
          className="inline-flex items-center gap-1 rounded-[var(--rb-r-sm)] border border-zinc-200 bg-white px-3 py-1.5 text-[11px] font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-40 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-zinc-300 dark:hover:bg-white/[0.08]"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Previous
        </button>
        <button
          type="button"
          disabled={currentStep >= steps.length - 1}
          onClick={() => setCurrentStep((p) => Math.min(steps.length - 1, p + 1))}
          className="inline-flex items-center gap-1 rounded-[var(--rb-r-sm)] bg-zinc-950 px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-zinc-800 disabled:opacity-40 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
        >
          Next step
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

// ---------- 13. Interactive Knowledge-Check Quiz Widget ----------

interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation?: string;
}

const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F"];

export function QuizWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : "Knowledge Check";
  const questions: QuizQuestion[] = useMemo(() => {
    if (!Array.isArray(data.questions)) return [];
    return data.questions
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
      .map((x) => ({
        question: String(x.question ?? "Question"),
        options: Array.isArray(x.options) ? x.options.map((o) => String(o)) : [],
        correctIndex: Math.max(0, Number(x.correctIndex ?? x.answerIndex ?? 0)),
        explanation: typeof x.explanation === "string" ? x.explanation : undefined,
      }))
      .filter((q) => q.options.length >= 2);
  }, [data.questions]);

  const [answers, setAnswers] = useState<Record<number, number>>({});

  if (questions.length === 0) return null;

  const answeredCount = Object.keys(answers).length;
  const correctCount = questions.reduce(
    (acc, q, idx) => (answers[idx] === q.correctIndex ? acc + 1 : acc),
    0
  );

  return (
    <div className="rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/[0.10] dark:bg-[#141417]">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h4 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">{title}</h4>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-zinc-200/80 px-2.5 py-0.5 font-mono text-[11px] font-medium text-zinc-800 dark:bg-white/[0.08] dark:text-zinc-200">
            Score: {correctCount}/{questions.length}
          </span>
          {answeredCount > 0 && (
            <button
              type="button"
              onClick={() => setAnswers({})}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          )}
        </div>
      </div>

      <div className="space-y-3">
        {questions.map((q, qIdx) => {
          const picked = answers[qIdx];
          const isAnswered = picked !== undefined;
          return (
            <div
              key={qIdx}
              className="rounded-[var(--rb-r-md)] border border-zinc-200 bg-white p-3.5 dark:border-white/[0.08] dark:bg-white/[0.03]"
            >
              <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                {qIdx + 1}. {q.question}
              </p>
              <div className="mt-2.5 grid gap-1.5">
                {q.options.map((opt, oIdx) => {
                  const isCorrect = oIdx === q.correctIndex;
                  const isPicked = picked === oIdx;
                  let stateStyle =
                    "border-zinc-200 bg-zinc-50/70 text-zinc-700 hover:border-zinc-300 hover:bg-zinc-100 dark:border-white/[0.08] dark:bg-white/[0.02] dark:text-zinc-300 dark:hover:border-white/20";
                  if (isAnswered) {
                    if (isCorrect) {
                      stateStyle =
                        "border-emerald-400 bg-emerald-50 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200";
                    } else if (isPicked) {
                      stateStyle =
                        "border-rose-400 bg-rose-50 text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200";
                    } else {
                      stateStyle =
                        "border-zinc-200/70 bg-zinc-50/40 text-zinc-400 dark:border-white/[0.05] dark:text-zinc-500";
                    }
                  }
                  return (
                    <button
                      key={oIdx}
                      type="button"
                      disabled={isAnswered}
                      onClick={() => setAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))}
                      className={`flex items-center justify-between gap-2.5 rounded-[var(--rb-r-sm)] border px-3 py-2 text-left text-xs transition ${stateStyle}`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-black/5 font-mono text-[10px] font-semibold dark:bg-white/10">
                          {OPTION_LETTERS[oIdx] ?? oIdx + 1}
                        </span>
                        <span>{opt}</span>
                      </span>
                      {isAnswered && isCorrect && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />}
                      {isAnswered && isPicked && !isCorrect && <XCircle className="h-4 w-4 shrink-0 text-rose-500" />}
                    </button>
                  );
                })}
              </div>
              {isAnswered && q.explanation && (
                <p className="mt-2.5 rounded-md border border-zinc-200/70 bg-zinc-50 px-3 py-2 text-[11px] leading-relaxed text-zinc-600 dark:border-white/[0.06] dark:bg-white/[0.04] dark:text-zinc-300">
                  {q.explanation}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- 14. Interactive Flashcards Widget ----------

interface FlashcardItem {
  front: string;
  back: string;
  tag?: string;
}

export function FlashcardsWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : "Study Flashcards";
  const cards: FlashcardItem[] = useMemo(() => {
    if (!Array.isArray(data.cards)) return [];
    return data.cards
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
      .map((x) => ({
        front: String(x.front ?? x.term ?? "Concept"),
        back: String(x.back ?? x.definition ?? ""),
        tag: typeof x.tag === "string" ? x.tag : undefined,
      }));
  }, [data.cards]);

  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);

  if (cards.length === 0) return null;
  const card = cards[Math.min(index, cards.length - 1)];

  const go = (next: number) => {
    setFlipped(false);
    setIndex(next);
  };

  return (
    <div className="rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/[0.10] dark:bg-[#141417]">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h4 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">{title}</h4>
        <span className="rounded-full bg-zinc-200/70 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-700 dark:bg-white/[0.08] dark:text-zinc-300">
          {index + 1} / {cards.length}
        </span>
      </div>

      <button
        type="button"
        onClick={() => setFlipped((prev) => !prev)}
        className={`flex min-h-[136px] w-full flex-col items-center justify-center rounded-[var(--rb-r-md)] border p-6 text-center shadow-xs transition-all duration-200 ${
          flipped
            ? "border-indigo-300 bg-indigo-50/60 dark:border-indigo-500/35 dark:bg-indigo-500/10"
            : "border-zinc-200 bg-white hover:border-zinc-300 dark:border-white/[0.10] dark:bg-white/[0.03] dark:hover:border-white/20"
        }`}
      >
        <span className="mb-2.5 rounded-full bg-zinc-100 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:bg-white/[0.08] dark:text-zinc-400">
          {flipped ? "Definition / Answer" : card.tag ?? "Term · Click to flip"}
        </span>
        <p className="max-w-lg text-sm font-medium leading-relaxed text-zinc-950 dark:text-zinc-100">
          {flipped ? card.back : card.front}
        </p>
      </button>

      <div className="mt-3 flex items-center justify-between">
        <button
          type="button"
          disabled={index === 0}
          onClick={() => go(Math.max(0, index - 1))}
          className="inline-flex items-center gap-1 rounded-[var(--rb-r-sm)] border border-zinc-200 bg-white px-3 py-1.5 text-[11px] font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-40 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-zinc-300"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Prev
        </button>
        <div className="flex items-center gap-1">
          {cards.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Card ${i + 1}`}
              onClick={() => go(i)}
              className={`h-1.5 rounded-full transition-all ${
                i === index ? "w-4 bg-zinc-900 dark:bg-white" : "w-1.5 bg-zinc-300 dark:bg-zinc-600"
              }`}
            />
          ))}
        </div>
        <button
          type="button"
          disabled={index >= cards.length - 1}
          onClick={() => go(Math.min(cards.length - 1, index + 1))}
          className="inline-flex items-center gap-1 rounded-[var(--rb-r-sm)] bg-zinc-950 px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-zinc-800 disabled:opacity-40 dark:bg-white dark:text-zinc-950"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

// ---------- 15. Interactive Hierarchy / Tree Explorer Widget ----------

interface TreeNode {
  label: string;
  badge?: string;
  detail?: string;
  children?: TreeNode[];
}

function parseTreeNode(raw: unknown): TreeNode | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const children = Array.isArray(r.children)
    ? r.children.map(parseTreeNode).filter((n): n is TreeNode => n !== null)
    : undefined;
  return {
    label: String(r.label ?? "Node"),
    badge: typeof r.badge === "string" ? r.badge : undefined,
    detail: typeof r.detail === "string" ? r.detail : undefined,
    children,
  };
}

function TreeBranch({ node, depth = 0 }: { node: TreeNode; depth?: number }) {
  const [open, setOpen] = useState(depth < 2);
  const hasChildren = Boolean(node.children && node.children.length > 0);

  return (
    <div className={depth > 0 ? "ml-3.5 border-l border-zinc-200 pl-3 dark:border-white/[0.10]" : ""}>
      <div className="flex items-start gap-1.5 py-1">
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setOpen((p) => !p)}
            className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-200/60 hover:text-zinc-800 dark:hover:bg-white/[0.08] dark:hover:text-white"
            aria-label={open ? "Collapse branch" : "Expand branch"}
          >
            <ChevronRight className={`h-3 w-3 transition-transform ${open ? "rotate-90" : ""}`} />
          </button>
        ) : (
          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-300 dark:bg-zinc-600" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100">{node.label}</span>
            {node.badge && (
              <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700 dark:bg-white/[0.08] dark:text-zinc-300">
                {node.badge}
              </span>
            )}
          </div>
          {node.detail && (
            <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">{node.detail}</p>
          )}
        </div>
      </div>
      {hasChildren && open && (
        <div>
          {node.children!.map((child, idx) => (
            <TreeBranch key={idx} node={child} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

export function TreeWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : "Structure Explorer";
  const nodes = useMemo(() => {
    if (Array.isArray(data.nodes)) {
      return data.nodes.map(parseTreeNode).filter((n): n is TreeNode => n !== null);
    }
    if (data.root) {
      const single = parseTreeNode(data.root);
      return single ? [single] : [];
    }
    return [];
  }, [data.nodes, data.root]);

  if (nodes.length === 0) return null;

  return (
    <div className="rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/[0.10] dark:bg-[#141417]">
      <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
        <FolderTree className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />
        <span>{title}</span>
      </div>
      <div className="rounded-[var(--rb-r-md)] border border-zinc-200 bg-white p-3.5 dark:border-white/[0.08] dark:bg-white/[0.03]">
        {nodes.map((node, idx) => (
          <TreeBranch key={idx} node={node} />
        ))}
      </div>
    </div>
  );
}

// ---------- 16. Interactive Kanban Board Widget ----------

interface KanbanColumn {
  title: string;
  items: { title: string; description?: string; tag?: string }[];
}

export function KanbanWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : "Action Board";
  const columns: KanbanColumn[] = useMemo(() => {
    if (!Array.isArray(data.columns)) return [];
    return data.columns
      .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
      .map((c) => ({
        title: String(c.title ?? "Column"),
        items: Array.isArray(c.items)
          ? c.items
              .filter((i): i is Record<string, unknown> => Boolean(i && typeof i === "object"))
              .map((i) => ({
                title: String(i.title ?? "Task"),
                description: typeof i.description === "string" ? i.description : undefined,
                tag: typeof i.tag === "string" ? i.tag : undefined,
              }))
          : [],
      }));
  }, [data.columns]);

  if (columns.length === 0) return null;

  const colsClass =
    columns.length === 1
      ? "grid-cols-1"
      : columns.length === 2
        ? "grid-cols-1 sm:grid-cols-2"
        : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3";

  return (
    <div className="rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/[0.10] dark:bg-[#141417]">
      <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
        <Kanban className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />
        <span>{title}</span>
      </div>
      <div className={`grid gap-2.5 ${colsClass}`}>
        {columns.map((col, cIdx) => (
          <div
            key={cIdx}
            className="rounded-[var(--rb-r-md)] border border-zinc-200 bg-zinc-100/60 p-2.5 dark:border-white/[0.08] dark:bg-white/[0.02]"
          >
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">
                {col.title}
              </span>
              <span className="rounded-full bg-zinc-200 px-1.5 py-0.5 font-mono text-[10px] text-zinc-700 dark:bg-white/[0.08] dark:text-zinc-300">
                {col.items.length}
              </span>
            </div>
            <div className="space-y-1.5">
              {col.items.map((item, iIdx) => (
                <div
                  key={iIdx}
                  className="rounded-[var(--rb-r-sm)] border border-zinc-200 bg-white p-2.5 text-xs transition hover:border-zinc-300 dark:border-white/[0.08] dark:bg-[#18181b] dark:hover:border-white/20"
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">{item.title}</span>
                    {item.tag && (
                      <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-600 dark:bg-white/[0.08] dark:text-zinc-300">
                        {item.tag}
                      </span>
                    )}
                  </div>
                  {item.description && (
                    <p className="mt-1 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                      {item.description}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- 17. Rich Policy / SLA / Warning Callout Widget ----------

export function CalloutWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : "Key Takeaway";
  const body =
    typeof data.body === "string"
      ? data.body
      : typeof data.summary === "string"
        ? data.summary
        : "";
  const severity =
    data.severity === "warning" ||
    data.severity === "danger" ||
    data.severity === "success" ||
    data.severity === "info"
      ? data.severity
      : "info";
  const highlights = Array.isArray(data.highlights) ? data.highlights.map((h) => String(h)) : [];

  if (!body && highlights.length === 0) return null;

  const styles = {
    info: {
      wrap: "border-blue-200 border-l-blue-500 bg-blue-50/60 dark:border-blue-500/25 dark:border-l-blue-400 dark:bg-blue-500/[0.07]",
      icon: <Info className="h-4 w-4 text-blue-600 dark:text-blue-400" />,
      title: "text-blue-950 dark:text-blue-200",
    },
    success: {
      wrap: "border-emerald-200 border-l-emerald-500 bg-emerald-50/60 dark:border-emerald-500/25 dark:border-l-emerald-400 dark:bg-emerald-500/[0.07]",
      icon: <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />,
      title: "text-emerald-950 dark:text-emerald-200",
    },
    warning: {
      wrap: "border-amber-200 border-l-amber-500 bg-amber-50/60 dark:border-amber-500/25 dark:border-l-amber-400 dark:bg-amber-500/[0.07]",
      icon: <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />,
      title: "text-amber-950 dark:text-amber-200",
    },
    danger: {
      wrap: "border-rose-200 border-l-rose-500 bg-rose-50/60 dark:border-rose-500/25 dark:border-l-rose-400 dark:bg-rose-500/[0.07]",
      icon: <ShieldAlert className="h-4 w-4 text-rose-600 dark:text-rose-400" />,
      title: "text-rose-950 dark:text-rose-200",
    },
  }[severity];

  return (
    <div className={`rounded-[var(--rb-r-lg)] border border-l-4 p-4 ${styles.wrap}`}>
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 shrink-0">{styles.icon}</span>
        <div className="min-w-0 flex-1">
          <h4 className={`text-[13px] font-semibold ${styles.title}`}>{title}</h4>
          {body && <p className="mt-1 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">{body}</p>}
          {highlights.length > 0 && (
            <ul className="mt-2.5 space-y-1">
              {highlights.map((h, i) => (
                <li key={i} className="flex items-start gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-50" />
                  <span>{h}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- 18. Interactive Radial / Donut Breakdown Widget ----------

interface RadialSegment {
  label: string;
  value: number;
  unit?: string;
}

const RADIAL_COLORS = ["#6366f1", "#10b981", "#3b82f6", "#f59e0b", "#ec4899", "#8b5cf6"];

export function RadialWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : "Distribution Breakdown";
  const unit = typeof data.unit === "string" ? data.unit : "";
  const segments: RadialSegment[] = useMemo(() => {
    if (!Array.isArray(data.segments)) return [];
    return data.segments
      .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
      .map((s) => ({
        label: String(s.label ?? "Item"),
        value: Math.max(0, Number(s.value ?? 0)),
        unit: typeof s.unit === "string" ? s.unit : undefined,
      }))
      .filter((s) => s.value > 0);
  }, [data.segments]);

  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const total = segments.reduce((sum, s) => sum + s.value, 0);
  if (segments.length === 0 || total <= 0) return null;

  const radius = 48;
  const circumference = 2 * Math.PI * radius;
  let accumulated = 0;

  const selected = activeIdx !== null ? segments[activeIdx] : null;

  return (
    <div className="rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/[0.10] dark:bg-[#141417]">
      <div className="mb-3.5 flex items-center gap-2 text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
        <PieChart className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />
        <span>{title}</span>
      </div>

      <div className="flex flex-col items-center gap-5 sm:flex-row">
        <div className="relative flex h-36 w-36 shrink-0 items-center justify-center">
          <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="12"
              className="text-zinc-200/80 dark:text-white/[0.06]"
            />
            {segments.map((seg, idx) => {
              const fraction = seg.value / total;
              const dash = fraction * circumference;
              const offset = -accumulated * circumference;
              accumulated += fraction;
              const isHighlighted = activeIdx === idx;
              return (
                <circle
                  key={idx}
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  stroke={RADIAL_COLORS[idx % RADIAL_COLORS.length]}
                  strokeWidth={isHighlighted ? 16 : 12}
                  strokeDasharray={`${dash} ${circumference - dash}`}
                  strokeDashoffset={offset}
                  className="cursor-pointer transition-all duration-200"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onMouseLeave={() => setActiveIdx(null)}
                  onClick={() => setActiveIdx((p) => (p === idx ? null : idx))}
                />
              );
            })}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-sm font-semibold text-zinc-950 tabular-nums dark:text-white">
              {selected ? `${Math.round((selected.value / total) * 100)}%` : `${total}${unit ? ` ${unit}` : ""}`}
            </span>
            <span className="max-w-[74px] truncate text-[10px] text-zinc-500 dark:text-zinc-400">
              {selected ? selected.label : "Total"}
            </span>
          </div>
        </div>

        <div className="w-full flex-1 space-y-1.5">
          {segments.map((seg, idx) => {
            const pct = Math.round((seg.value / total) * 100);
            const isHighlighted = activeIdx === idx;
            return (
              <button
                key={idx}
                type="button"
                onMouseEnter={() => setActiveIdx(idx)}
                onMouseLeave={() => setActiveIdx(null)}
                onClick={() => setActiveIdx((p) => (p === idx ? null : idx))}
                className={`flex w-full items-center justify-between gap-2 rounded-[var(--rb-r-sm)] border px-3 py-2 text-left text-xs transition ${
                  isHighlighted
                    ? "border-zinc-300 bg-white shadow-2xs dark:border-white/[0.16] dark:bg-white/[0.06]"
                    : "border-transparent bg-white/70 hover:bg-white dark:bg-white/[0.02] dark:hover:bg-white/[0.05]"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: RADIAL_COLORS[idx % RADIAL_COLORS.length] }}
                  />
                  <span className="truncate font-medium text-zinc-800 dark:text-zinc-200">
                    {seg.label}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                  {seg.value}
                  {seg.unit ?? unit ? ` ${seg.unit ?? unit}` : ""} ({pct}%)
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
