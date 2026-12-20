import { useMemo, useState, type ReactNode } from "react";
import {
  Activity,
  ArrowDown,
  Box,
  Calculator,
  Check,
  Cloud,
  Code2,
  Cpu,
  Database,
  Globe,
  Layers,
  Loader2,
  RotateCcw,
  Server,
  ShieldCheck,
  TrendingUp,
  Users,
  Workflow,
  Zap,
} from "lucide-react";

import {
  AccordionWidget,
  CalloutWidget,
  ComparisonWidget,
  FlashcardsWidget,
  KanbanWidget,
  KpiWidget,
  ProsConsWidget,
  QuizWidget,
  RadialWidget,
  StepsWidget,
  TabsWidget,
  TreeWidget,
} from "./ExtendedWidgets";

export type WidgetFenceKind =
  | "diagram"
  | "calculator"
  | "chart"
  | "timeline"
  | "checklist"
  | "cards"
  | "kpi"
  | "comparison"
  | "proscons"
  | "accordion"
  | "tabs"
  | "steps"
  | "quiz"
  | "flashcards"
  | "tree"
  | "kanban"
  | "callout"
  | "radial";

export const WIDGET_FENCE_KINDS = new Set<string>([
  "diagram",
  "calculator",
  "chart",
  "timeline",
  "checklist",
  "cards",
  "kpi",
  "comparison",
  "proscons",
  "accordion",
  "tabs",
  "steps",
  "quiz",
  "flashcards",
  "tree",
  "kanban",
  "callout",
  "radial",
]);

export function renderWidgetIcon(iconName?: string, className = "h-4 w-4"): ReactNode {
  switch ((iconName || "").toLowerCase().trim()) {
    case "cpu":
    case "ai":
    case "gpu":
    case "model":
      return <Cpu className={className} />;
    case "server":
    case "backend":
    case "api":
      return <Server className={className} />;
    case "globe":
    case "web":
    case "network":
    case "region":
      return <Globe className={className} />;
    case "database":
    case "db":
    case "storage":
      return <Database className={className} />;
    case "chart":
    case "dashboard":
    case "analytics":
      return <TrendingUp className={className} />;
    case "activity":
    case "monitor":
    case "telemetry":
      return <Activity className={className} />;
    case "shield":
    case "security":
    case "audit":
      return <ShieldCheck className={className} />;
    case "cloud":
      return <Cloud className={className} />;
    case "layers":
    case "stack":
      return <Layers className={className} />;
    case "zap":
    case "energy":
    case "power":
      return <Zap className={className} />;
    case "code":
      return <Code2 className={className} />;
    case "users":
    case "team":
      return <Users className={className} />;
    case "workflow":
    case "pipeline":
      return <Workflow className={className} />;
    case "calculator":
    case "calc":
      return <Calculator className={className} />;
    default:
      return <Box className={className} />;
  }
}

export function tryParseWidgetJson(raw: string): Record<string, unknown> | null {
  const cleaned = raw.trim().replace(/,\s*([}\]])/g, "$1");
  if (!cleaned) return null;

  const parseObj = (candidate: string): Record<string, unknown> | null => {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Ignore parse failure and try fallback recovery below
    }
    return null;
  };

  if (cleaned.startsWith("{")) {
    const direct = parseObj(cleaned);
    if (direct) return direct;
  }

  // Handle unbraced key: value payloads occasionally emitted by fast LLMs (e.g. Title: X \n items: [...])
  const lines = cleaned.split("\n");
  const normalizedLines: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    const unquotedLine = line.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*(.+)$/);
    if (unquotedLine) {
      const key = unquotedLine[1].toLowerCase();
      let val = unquotedLine[2].trim().replace(/,\s*$/, "");
      if (
        !val.startsWith("{") &&
        !val.startsWith("[") &&
        !val.startsWith('"') &&
        !/^(?:true|false|null|-?\d+(?:\.\d+)?)$/.test(val)
      ) {
        val = JSON.stringify(val);
      }
      normalizedLines.push(`"${key}": ${val}`);
    } else {
      normalizedLines.push(line);
    }
  }
  const rebuilt = `{${normalizedLines.join("\n").replace(/([}\]"0-9]|true|false|null)\s*\n\s*"/g, '$1,\n"')}}`
    .replace(/,\s*([}\]])/g, "$1");
  return parseObj(rebuilt);
}

// ---------- Safe Arithmetic Formula Evaluator (No eval / Function) ----------

type ExprToken =
  | { type: "num"; value: number }
  | { type: "id"; value: string }
  | { type: "op"; value: string }
  | { type: "lparen" }
  | { type: "rparen" }
  | { type: "comma" };

function tokenizeFormula(expr: string): ExprToken[] | null {
  const tokens: ExprToken[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const start = i;
      while (i < expr.length && /[0-9.]/.test(expr[i])) i += 1;
      const num = Number(expr.slice(start, i));
      if (!Number.isFinite(num)) return null;
      tokens.push({ type: "num", value: num });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      const start = i;
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) i += 1;
      tokens.push({ type: "id", value: expr.slice(start, i) });
      continue;
    }
    if ("+-*/%^".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i += 1;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i += 1;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i += 1;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma" });
      i += 1;
      continue;
    }
    return null;
  }
  return tokens;
}

export function safeEvalFormula(
  formula: string,
  scope: Record<string, number>
): number | null {
  const tokens = tokenizeFormula(formula);
  if (!tokens || tokens.length === 0) return null;
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpr = (): number | null => parseAddSub();

  const parseAddSub = (): number | null => {
    let left = parseMulDiv();
    if (left === null) return null;
    while (pos < tokens.length) {
      const tok = peek();
      if (tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
        consume();
        const right = parseMulDiv();
        if (right === null) return null;
        left = tok.value === "+" ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseMulDiv = (): number | null => {
    let left = parsePow();
    if (left === null) return null;
    while (pos < tokens.length) {
      const tok = peek();
      if (tok.type === "op" && (tok.value === "*" || tok.value === "/" || tok.value === "%")) {
        consume();
        const right = parsePow();
        if (right === null) return null;
        if (tok.value === "*") left *= right;
        else if (tok.value === "/") left = right === 0 ? 0 : left / right;
        else left = right === 0 ? 0 : left % right;
      } else {
        break;
      }
    }
    return left;
  };

  const parsePow = (): number | null => {
    const base = parseUnary();
    if (base === null) return null;
    const tok = peek();
    if (tok && tok.type === "op" && tok.value === "^") {
      consume();
      const exp = parsePow();
      if (exp === null) return null;
      return Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (): number | null => {
    const tok = peek();
    if (tok && tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
      consume();
      const val = parseUnary();
      if (val === null) return null;
      return tok.value === "-" ? -val : val;
    }
    return parsePrimary();
  };

  const parsePrimary = (): number | null => {
    const tok = peek();
    if (!tok) return null;
    if (tok.type === "num") {
      consume();
      return tok.value;
    }
    if (tok.type === "lparen") {
      consume();
      const inner = parseExpr();
      if (inner === null || pos >= tokens.length || peek().type !== "rparen") return null;
      consume();
      return inner;
    }
    if (tok.type === "id") {
      consume();
      if (pos < tokens.length && peek().type === "lparen") {
        consume();
        const args: number[] = [];
        if (pos < tokens.length && peek().type !== "rparen") {
          while (true) {
            const arg = parseExpr();
            if (arg === null) return null;
            args.push(arg);
            if (pos < tokens.length && peek().type === "comma") {
              consume();
              continue;
            }
            break;
          }
        }
        if (pos >= tokens.length || peek().type !== "rparen") return null;
        consume();
        switch (tok.value) {
          case "min":
            return args.length > 0 ? Math.min(...args) : null;
          case "max":
            return args.length > 0 ? Math.max(...args) : null;
          case "abs":
            return args.length === 1 ? Math.abs(args[0]) : null;
          case "sqrt":
            return args.length === 1 ? Math.sqrt(Math.max(0, args[0])) : null;
          case "round":
            return args.length === 1 ? Math.round(args[0]) : null;
          case "pow":
            return args.length === 2 ? Math.pow(args[0], args[1]) : null;
          case "log10":
            return args.length === 1 && args[0] > 0 ? Math.log10(args[0]) : null;
          default:
            return null;
        }
      }
      if (Object.prototype.hasOwnProperty.call(scope, tok.value)) {
        return scope[tok.value];
      }
      if (tok.value === "pi") return Math.PI;
      if (tok.value === "e") return Math.E;
      return 0;
    }
    return null;
  };

  const result = parseExpr();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) {
    return null;
  }
  return result;
}

// ---------- 1. Architecture / Flowchart Diagram Widget ----------

interface DiagramNode {
  label: string;
  subtitle?: string;
  icon?: string;
  highlight?: boolean;
}

function DiagramWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : null;
  const rawLayers = Array.isArray(data.layers) ? data.layers : [];
  const layers: DiagramNode[][] = rawLayers
    .map((layer) => {
      const items = Array.isArray(layer) ? layer : [layer];
      return items
        .filter((n): n is Record<string, unknown> => Boolean(n && typeof n === "object"))
        .map((n) => ({
          label: String(n.label ?? "Step"),
          subtitle: typeof n.subtitle === "string" ? n.subtitle : undefined,
          icon: typeof n.icon === "string" ? n.icon : undefined,
          highlight: Boolean(n.highlight),
        }));
    })
    .filter((layer) => layer.length > 0);

  if (layers.length === 0) return null;

  return (
    <div className="rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-50/70 p-3.5 sm:p-4 dark:border-white/[0.10] dark:bg-[#141417]">
      {title && (
        <div className="mb-3 flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300">
          <Workflow className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-400" />
          <span>{title}</span>
        </div>
      )}

      <div className="space-y-2">
        {layers.map((layer, layerIdx) => {
          const colsClass =
            layer.length >= 3
              ? "grid-cols-1 sm:grid-cols-3"
              : layer.length === 2
                ? "grid-cols-1 sm:grid-cols-2"
                : "grid-cols-1";
          return (
            <div key={layerIdx} className="space-y-2">
              <div className={`grid gap-2.5 ${colsClass}`}>
                {layer.map((node, nodeIdx) => (
                  <div
                    key={nodeIdx}
                    className={`flex flex-col items-center justify-center rounded-[var(--rb-r-md)] border px-3.5 py-3 text-center transition ${
                      node.highlight
                        ? "border-zinc-900 bg-zinc-950 text-white dark:border-white/[0.18] dark:bg-[#09090b]"
                        : "border-zinc-200 bg-white text-zinc-900 dark:border-white/[0.10] dark:bg-white/[0.03] dark:text-zinc-100"
                    }`}
                  >
                    <span
                      className={`mb-1.5 inline-flex items-center justify-center ${
                        node.highlight ? "text-white" : "text-zinc-600 dark:text-zinc-300"
                      }`}
                    >
                      {renderWidgetIcon(node.icon, "h-4 w-4")}
                    </span>
                    <span className="text-[13px] font-medium leading-snug">{node.label}</span>
                    {node.subtitle && (
                      <span
                        className={`mt-0.5 text-[11.5px] leading-snug ${
                          node.highlight ? "text-zinc-300" : "text-zinc-500 dark:text-zinc-400"
                        }`}
                      >
                        {node.subtitle}
                      </span>
                    )}
                  </div>
                ))}
              </div>
              {layerIdx < layers.length - 1 && (
                <div className="flex justify-center py-0.5 text-zinc-400 dark:text-zinc-500">
                  <ArrowDown className="h-3.5 w-3.5" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- 2. Interactive Calculator Prototype Widget ----------

interface CalcInput {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unit: string;
}

interface CalcOutput {
  label: string;
  sublabel?: string;
  formula: string;
  unit: string;
  decimals: number;
  accent?: string;
}

type WidgetAccent = "blue" | "indigo" | "emerald" | "amber" | "violet" | "rose";

export const ACCENT_CLASSES: Record<
  WidgetAccent,
  { text: string; bar: string; thumb: string; softBg: string }
> = {
  blue: {
    text: "text-blue-600 dark:text-blue-400",
    bar: "#2563eb",
    thumb: "accent-blue-600 dark:accent-blue-400",
    softBg: "bg-blue-500/10",
  },
  indigo: {
    text: "text-indigo-600 dark:text-indigo-400",
    bar: "#4f46e5",
    thumb: "accent-indigo-600 dark:accent-indigo-400",
    softBg: "bg-indigo-500/10",
  },
  emerald: {
    text: "text-emerald-600 dark:text-emerald-400",
    bar: "#059669",
    thumb: "accent-emerald-600 dark:accent-emerald-400",
    softBg: "bg-emerald-500/10",
  },
  amber: {
    text: "text-amber-600 dark:text-amber-400",
    bar: "#d97706",
    thumb: "accent-amber-600 dark:accent-amber-400",
    softBg: "bg-amber-500/10",
  },
  violet: {
    text: "text-violet-600 dark:text-violet-400",
    bar: "#7c3aed",
    thumb: "accent-violet-600 dark:accent-violet-400",
    softBg: "bg-violet-500/10",
  },
  rose: {
    text: "text-rose-600 dark:text-rose-400",
    bar: "#e11d48",
    thumb: "accent-rose-600 dark:accent-rose-400",
    softBg: "bg-rose-500/10",
  },
};

export function resolveWidgetAccent(requested: unknown, contextText: string): WidgetAccent {
  if (typeof requested === "string") {
    const norm = requested.trim().toLowerCase();
    if (norm in ACCENT_CLASSES) {
      return norm as WidgetAccent;
    }
  }
  const lower = contextText.toLowerCase();
  if (/\b(carbon|co2|emission|eco|sustainab|green|climate|renewable|solar|watt|kwh|revenue|profit)\b/.test(lower)) {
    return "emerald";
  }
  if (/\b(disruption|risk|alert|warning|fault|overload|failure|delay)\b/.test(lower)) {
    return "amber";
  }
  if (/\b(academic|timetable|schedule|student|teacher|faculty|classroom|curriculum|governance|ieee)\b/.test(lower)) {
    return "indigo";
  }
  if (/\b(ai|neural|model|ml|inference|llm|intelligence|recommend)\b/.test(lower)) {
    return "violet";
  }
  if (/\b(health|medical|clinical|patient|security|threat|breach)\b/.test(lower)) {
    return "rose";
  }
  return "blue";
}

function CalculatorWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : "Interactive Calculator";
  const badge = typeof data.badge === "string" ? data.badge : "Interactive prototype";

  const inputs: CalcInput[] = useMemo(() => {
    if (!Array.isArray(data.inputs)) return [];
    return data.inputs
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item, idx) => {
        const min = Number(item.min ?? 0);
        const max = Number(item.max ?? 100);
        const step = Number(item.step ?? 1);
        const def = Number(item.default ?? item.value ?? min);
        return {
          id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `v${idx}`,
          label: String(item.label ?? `Input ${idx + 1}`),
          min: Number.isFinite(min) ? min : 0,
          max: Number.isFinite(max) && max > min ? max : min + 100,
          step: Number.isFinite(step) && step > 0 ? step : 1,
          defaultValue: Number.isFinite(def) ? def : min,
          unit: typeof item.unit === "string" ? item.unit : "",
        };
      });
  }, [data.inputs]);

  const outputs: CalcOutput[] = useMemo(() => {
    if (!Array.isArray(data.outputs)) return [];
    return data.outputs
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item, idx) => ({
        label: String(item.label ?? `Result ${idx + 1}`),
        sublabel: typeof item.sublabel === "string" ? item.sublabel : undefined,
        formula: typeof item.formula === "string" ? item.formula : "0",
        unit: typeof item.unit === "string" ? item.unit : "",
        decimals:
          typeof item.decimals === "number" && item.decimals >= 0 && item.decimals <= 6
            ? Math.round(item.decimals)
            : 2,
        accent: typeof item.accent === "string" ? item.accent : undefined,
      }));
  }, [data.outputs]);

  const initialScope = useMemo(() => {
    const map: Record<string, number> = {};
    for (const inp of inputs) map[inp.id] = inp.defaultValue;
    return map;
  }, [inputs]);

  const [values, setValues] = useState<Record<string, number>>(initialScope);

  if (inputs.length === 0 || outputs.length === 0) return null;

  const isModified = inputs.some((inp) => values[inp.id] !== inp.defaultValue);
  const contextStr = `${title} ${outputs.map((o) => o.label).join(" ")} ${inputs.map((i) => i.label).join(" ")}`;
  const widgetAccent = resolveWidgetAccent(data.accent ?? data.theme, contextStr);
  const widgetTheme = ACCENT_CLASSES[widgetAccent];

  return (
    <div className="rounded-[var(--rb-r-lg)] border border-zinc-200/90 bg-white p-4 shadow-[0_1px_4px_rgba(0,0,0,0.03)] dark:border-white/[0.10] dark:bg-[#141417]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={`flex h-6 w-6 items-center justify-center rounded-md ${widgetTheme.softBg}`}>
            <Calculator className={`h-3.5 w-3.5 ${widgetTheme.text}`} />
          </span>
          <h5 className="text-sm font-semibold tracking-[-0.01em] text-zinc-950 dark:text-zinc-100">
            {title}
          </h5>
        </div>
        <div className="flex items-center gap-2">
          {isModified && (
            <button
              type="button"
              onClick={() => setValues(initialScope)}
              title="Reset sliders"
              className="inline-flex items-center gap-1 rounded-[var(--rb-r-xs)] px-1.5 py-0.5 text-[11px] text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-zinc-100"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          )}
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-400">
            {badge}
          </span>
        </div>
      </div>

      <div
        className={`mt-4 grid gap-4 border-b border-zinc-200/80 pb-4 dark:border-white/[0.08] ${
          outputs.length === 1 ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2"
        }`}
      >
        {outputs.map((out, idx) => {
          const computed = safeEvalFormula(out.formula, values);
          const formatted =
            computed === null
              ? "—"
              : computed.toLocaleString(undefined, {
                  minimumFractionDigits: out.decimals,
                  maximumFractionDigits: out.decimals,
                });
          const outAccentKey =
            out.accent && out.accent in ACCENT_CLASSES
              ? (out.accent as WidgetAccent)
              : idx === outputs.length - 1
                ? widgetAccent
                : null;
          const outColorClass = outAccentKey
            ? ACCENT_CLASSES[outAccentKey].text
            : "text-zinc-950 dark:text-zinc-100";
          return (
            <div key={idx} className="min-w-0">
              <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">{out.label}</p>
              <p
                className={`mt-1 truncate text-xl font-semibold tracking-[-0.02em] tabular-nums sm:text-2xl ${outColorClass}`}
              >
                {formatted}
                {out.unit ? ` ${out.unit}` : ""}
              </p>
              {out.sublabel && (
                <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  {out.sublabel}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-4 space-y-3.5">
        {inputs.map((inp) => {
          const currentVal = values[inp.id] ?? inp.defaultValue;
          const span = Math.max(1e-9, inp.max - inp.min);
          const pct = Math.min(100, Math.max(0, ((currentVal - inp.min) / span) * 100));
          return (
            <label key={inp.id} className="block space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">{inp.label}</span>
                <span className="font-semibold tabular-nums text-zinc-950 dark:text-zinc-100">
                  {Number.isInteger(inp.step) ? currentVal : currentVal.toFixed(2)}
                  {inp.unit ? ` ${inp.unit}` : ""}
                </span>
              </div>
              <input
                type="range"
                min={inp.min}
                max={inp.max}
                step={inp.step}
                value={currentVal}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setValues((prev) => ({ ...prev, [inp.id]: next }));
                }}
                aria-label={inp.label}
                style={{
                  background: `linear-gradient(to right, ${widgetTheme.bar} 0%, ${widgetTheme.bar} ${pct}%, rgba(161,161,170,0.28) ${pct}%, rgba(161,161,170,0.28) 100%)`,
                }}
                className={`h-1.5 w-full cursor-pointer appearance-none rounded-full ${widgetTheme.thumb}`}
              />
            </label>
          );
        })}
      </div>
    </div>
  );
}

// ---------- 3. KPI Metrics & Chart Widget ----------

interface ChartMetric {
  label: string;
  value: string;
  sublabel?: string;
  icon?: string;
}

interface ChartSeries {
  name: string;
  data: number[];
}

function ChartWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : null;
  const subtitle = typeof data.subtitle === "string" ? data.subtitle : null;
  const badge = typeof data.badge === "string" ? data.badge : null;
  const chartTitle = typeof data.chartTitle === "string" ? data.chartTitle : null;
  const chartType = data.chartType === "bar" ? "bar" : "line";
  const unit = typeof data.unit === "string" ? data.unit : "";

  const metrics: ChartMetric[] = Array.isArray(data.metrics)
    ? data.metrics
        .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === "object"))
        .map((m) => ({
          label: String(m.label ?? ""),
          value: String(m.value ?? ""),
          sublabel: typeof m.sublabel === "string" ? m.sublabel : undefined,
          icon: typeof m.icon === "string" ? m.icon : undefined,
        }))
    : [];

  const labels: string[] = Array.isArray(data.labels)
    ? data.labels.map((l) => String(l))
    : [];

  const series: ChartSeries[] = Array.isArray(data.series)
    ? data.series
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
        .map((s, idx) => ({
          name: typeof s.name === "string" ? s.name : `Series ${idx + 1}`,
          data: Array.isArray(s.data)
            ? s.data.map((n) => (typeof n === "number" && Number.isFinite(n) ? n : Number(n) || 0))
            : [],
        }))
        .filter((s) => s.data.length > 0)
    : [];

  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (metrics.length === 0 && series.length === 0) return null;

  const primaryData = series[0]?.data ?? [];
  const allValues = series.flatMap((s) => s.data);
  const rawMin = allValues.length ? Math.min(...allValues) : 0;
  const rawMax = allValues.length ? Math.max(...allValues) : 100;
  const padding = Math.max(1, (rawMax - rawMin) * 0.15);
  const yMin = rawMin >= 0 ? Math.max(0, Math.floor(rawMin - padding)) : Math.floor(rawMin - padding);
  const yMax = Math.ceil(rawMax + padding);
  const ySpan = Math.max(1e-6, yMax - yMin);

  const svgWidth = 560;
  const svgHeight = 200;
  const padLeft = 56;
  const padRight = 18;
  const padTop = 16;
  const padBottom = 28;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const pointCount = Math.max(1, labels.length, primaryData.length);
  const getX = (idx: number) =>
    pointCount === 1
      ? padLeft + plotW / 2
      : padLeft + (idx / (pointCount - 1)) * plotW;
  const getY = (val: number) => padTop + plotH - ((val - yMin) / ySpan) * plotH;

  const yTicks = [0, 0.33, 0.66, 1].map((t) => Math.round((yMin + t * ySpan) * 10) / 10);

  return (
    <div className="rounded-[var(--rb-r-lg)] border border-zinc-200 bg-white p-4 dark:border-white/[0.10] dark:bg-[#141417]">
      {(title || badge) && (
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <TrendingUp className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="min-w-0">
              {title && (
                <h5 className="truncate text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                  {title}
                </h5>
              )}
              {subtitle && (
                <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">{subtitle}</p>
              )}
            </div>
          </div>
          {badge && (
            <span className="shrink-0 rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10.5px] font-medium text-zinc-600 dark:border-white/[0.10] dark:bg-white/[0.05] dark:text-zinc-300">
              {badge}
            </span>
          )}
        </div>
      )}

      {metrics.length > 0 && (
        <div className={`grid gap-2.5 sm:grid-cols-2 ${title || badge ? "mt-3.5" : ""}`}>
          {metrics.map((m, idx) => (
            <div
              key={idx}
              className="rounded-[var(--rb-r-md)] border border-zinc-200 bg-zinc-50/60 px-3 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.02]"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                <span className="truncate">{m.label}</span>
                {renderWidgetIcon(m.icon, "h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-500")}
              </div>
              <p className="mt-1 font-mono text-base font-semibold text-zinc-950 sm:text-lg dark:text-zinc-100">
                {m.value}
              </p>
              {m.sublabel && <p className="mt-0.5 text-[11px] text-zinc-500">{m.sublabel}</p>}
            </div>
          ))}
        </div>
      )}

      {primaryData.length > 0 && (
        <div className={metrics.length > 0 || title ? "mt-4" : ""}>
          <div className="mb-2 flex items-center justify-between gap-2">
            {chartTitle && (
              <span className="text-xs font-medium text-zinc-900 dark:text-zinc-200">
                {chartTitle}
              </span>
            )}
            {hoverIdx !== null && primaryData[hoverIdx] !== undefined && (
              <span className="rounded-[var(--rb-r-xs)] bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-white dark:bg-white dark:text-zinc-950">
                {labels[hoverIdx] ? `${labels[hoverIdx]}: ` : ""}
                {primaryData[hoverIdx]}
                {unit ? ` ${unit}` : ""}
              </span>
            )}
          </div>

          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="h-auto w-full overflow-visible select-none"
            role="img"
            aria-label={chartTitle || title || "Chart"}
          >
            {yTicks.map((tick, tIdx) => {
              const y = getY(tick);
              return (
                <g key={tIdx}>
                  <line
                    x1={padLeft}
                    x2={svgWidth - padRight}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeDasharray="3 3"
                    className="text-zinc-200 dark:text-white/[0.08]"
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-zinc-400 text-[10px] dark:fill-zinc-500"
                  >
                    {tick}
                    {unit ? ` ${unit}` : ""}
                  </text>
                </g>
              );
            })}

            {chartType === "bar" ? (
              primaryData.map((val, idx) => {
                const barSlot = plotW / Math.max(1, primaryData.length);
                const barW = Math.min(36, Math.max(10, barSlot * 0.56));
                const cx = padLeft + barSlot * (idx + 0.5);
                const y = getY(val);
                const h = Math.max(2, padTop + plotH - y);
                return (
                  <g
                    key={idx}
                    onMouseEnter={() => setHoverIdx(idx)}
                    onMouseLeave={() => setHoverIdx(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={cx - barW / 2}
                      y={y}
                      width={barW}
                      height={h}
                      rx={4}
                      className={
                        hoverIdx === idx
                          ? "fill-blue-500"
                          : "fill-blue-600/85 dark:fill-blue-500/80"
                      }
                    />
                  </g>
                );
              })
            ) : (
              <>
                <polyline
                  fill="none"
                  stroke="#3b82f6"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={primaryData.map((v, i) => `${getX(i)},${getY(v)}`).join(" ")}
                />
                {primaryData.map((val, idx) => (
                  <g
                    key={idx}
                    onMouseEnter={() => setHoverIdx(idx)}
                    onMouseLeave={() => setHoverIdx(null)}
                    className="cursor-pointer"
                  >
                    <circle cx={getX(idx)} cy={getY(val)} r={12} fill="transparent" />
                    <circle
                      cx={getX(idx)}
                      cy={getY(val)}
                      r={hoverIdx === idx ? 5 : 3.5}
                      className="fill-blue-500 stroke-white stroke-[1.5] dark:stroke-[#141417]"
                    />
                  </g>
                ))}
              </>
            )}

            {labels.map((lbl, idx) => {
              const x =
                chartType === "bar"
                  ? padLeft + (plotW / Math.max(1, labels.length)) * (idx + 0.5)
                  : getX(idx);
              return (
                <text
                  key={idx}
                  x={x}
                  y={svgHeight - 6}
                  textAnchor="middle"
                  className="fill-zinc-400 text-[10px] dark:fill-zinc-500"
                >
                  {lbl}
                </text>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}

// ---------- 4. Timeline / Roadmap Gantt Widget ----------

const BAR_COLORS: Record<string, string> = {
  emerald: "bg-emerald-500",
  teal: "bg-teal-500",
  blue: "bg-blue-500",
  indigo: "bg-indigo-500",
  violet: "bg-violet-500",
  amber: "bg-amber-500",
};

const DEFAULT_COLOR_CYCLE = ["emerald", "teal", "blue", "violet"];

function TimelineWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : null;
  const totalUnits = Math.max(
    1,
    typeof data.totalUnits === "number" && data.totalUnits > 0 ? data.totalUnits : 12
  );
  const unitLabel = typeof data.unitLabel === "string" ? data.unitLabel : "Week";

  const phases = Array.isArray(data.phases)
    ? data.phases
        .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === "object"))
        .map((p, idx) => {
          const start = Math.max(1, Math.min(totalUnits, Number(p.start ?? 1)));
          const end = Math.max(start, Math.min(totalUnits, Number(p.end ?? totalUnits)));
          const colorKey =
            typeof p.color === "string" && BAR_COLORS[p.color]
              ? p.color
              : DEFAULT_COLOR_CYCLE[idx % DEFAULT_COLOR_CYCLE.length];
          return {
            label: String(p.label ?? `Phase ${idx + 1}`),
            rangeLabel:
              typeof p.rangeLabel === "string"
                ? p.rangeLabel
                : `${unitLabel}s ${start}–${end}`,
            start,
            end,
            barClass: BAR_COLORS[colorKey],
          };
        })
    : [];

  if (phases.length === 0) return null;

  const axisPoints = [
    `${unitLabel} 1`,
    `${unitLabel} ${Math.max(2, Math.round(totalUnits * 0.33))}`,
    `${unitLabel} ${Math.max(3, Math.round(totalUnits * 0.66))}`,
    `${unitLabel} ${Math.round(totalUnits * 0.85)}`,
    String(totalUnits),
  ];

  return (
    <div className="rounded-[var(--rb-r-lg)] border border-zinc-200 bg-white p-4 dark:border-white/[0.10] dark:bg-[#141417]">
      {title && (
        <h5 className="mb-3 text-xs font-semibold text-zinc-900 dark:text-zinc-100">{title}</h5>
      )}
      <div className="space-y-3">
        {phases.map((phase, idx) => {
          const leftPct = ((phase.start - 1) / totalUnits) * 100;
          const widthPct = ((phase.end - phase.start + 1) / totalUnits) * 100;
          return (
            <div key={idx} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-zinc-900 dark:text-zinc-200">{phase.label}</span>
                <span className="shrink-0 text-[11px] text-zinc-500 dark:text-zinc-400">
                  {phase.rangeLabel}
                </span>
              </div>
              <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-white/[0.06]">
                <div
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  className={`absolute inset-y-0 rounded-full ${phase.barClass}`}
                />
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-zinc-100 pt-2 text-[10.5px] text-zinc-400 dark:border-white/[0.06] dark:text-zinc-500">
        {axisPoints.map((pt, idx) => (
          <span key={idx}>{pt}</span>
        ))}
      </div>
    </div>
  );
}

// ---------- 5. Interactive Checklist Widget ----------

interface ChecklistEntry {
  title: string;
  description?: string;
  defaultDone: boolean;
}

function ChecklistWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : "Checklist";
  const items: ChecklistEntry[] = useMemo(() => {
    if (!Array.isArray(data.items)) return [];
    return data.items
      .filter((i): i is Record<string, unknown> | string => Boolean(i))
      .map((item) =>
        typeof item === "string"
          ? { title: item, defaultDone: false }
          : {
              title: String(item.title ?? item.label ?? "Step"),
              description: typeof item.description === "string" ? item.description : undefined,
              defaultDone: Boolean(item.done),
            }
      );
  }, [data.items]);

  const [checkedMap, setCheckedMap] = useState<Record<number, boolean>>(() => {
    const map: Record<number, boolean> = {};
    items.forEach((it, idx) => {
      if (it.defaultDone) map[idx] = true;
    });
    return map;
  });

  if (items.length === 0) return null;

  const completedCount = items.reduce((acc, _, idx) => acc + (checkedMap[idx] ? 1 : 0), 0);

  return (
    <div className="rounded-[var(--rb-r-lg)] border border-zinc-200 bg-white p-4 dark:border-white/[0.10] dark:bg-[#141417]">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h5 className="text-xs font-semibold text-zinc-950 dark:text-zinc-100">{title}</h5>
        <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
          {completedCount}/{items.length} completed
        </span>
      </div>

      <div className="space-y-1.5">
        {items.map((item, idx) => {
          const isChecked = Boolean(checkedMap[idx]);
          return (
            <button
              key={idx}
              type="button"
              onClick={() =>
                setCheckedMap((prev) => ({ ...prev, [idx]: !prev[idx] }))
              }
              aria-pressed={isChecked}
              className={`flex w-full items-start gap-2.5 rounded-[var(--rb-r-md)] px-2 py-2 text-left transition hover:bg-zinc-50 dark:hover:bg-white/[0.04] ${
                isChecked ? "opacity-70" : ""
              }`}
            >
              <span
                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition ${
                  isChecked
                    ? "border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500"
                    : "border-zinc-300 bg-transparent dark:border-zinc-600"
                }`}
              >
                {isChecked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className={`block text-xs font-medium ${
                    isChecked
                      ? "line-through text-zinc-500 dark:text-zinc-400"
                      : "text-zinc-950 dark:text-zinc-100"
                  }`}
                >
                  {item.title}
                </span>
                {item.description && (
                  <span className="mt-0.5 block text-[11.5px] leading-snug text-zinc-500 dark:text-zinc-400">
                    {item.description}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------- 6. Structured Module / Feature Cards Widget ----------

function CardsWidget({ data }: { data: Record<string, unknown> }) {
  const title = typeof data.title === "string" ? data.title : null;
  const items = Array.isArray(data.items)
    ? data.items
        .filter((i): i is Record<string, unknown> => Boolean(i && typeof i === "object"))
        .map((i, idx) => ({
          number:
            typeof i.number === "string"
              ? i.number
              : String(idx + 1).padStart(2, "0"),
          title: String(i.title ?? `Module ${idx + 1}`),
          description: typeof i.description === "string" ? i.description : undefined,
          badge: typeof i.badge === "string" ? i.badge : undefined,
          icon: typeof i.icon === "string" ? i.icon : undefined,
        }))
    : [];

  if (items.length === 0) return null;

  return (
    <div className="space-y-2.5">
      {title && (
        <h5 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">{title}</h5>
      )}
      <div className="divide-y divide-zinc-200/80 overflow-hidden rounded-[var(--rb-r-lg)] border border-zinc-200 bg-white dark:divide-white/[0.08] dark:border-white/[0.10] dark:bg-[#141417]">
        {items.map((item, idx) => (
          <div key={idx} className="flex items-start gap-3 p-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--rb-r-md)] border border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-white/[0.10] dark:bg-white/[0.04] dark:text-zinc-200">
              {item.icon ? (
                renderWidgetIcon(item.icon, "h-4 w-4")
              ) : (
                <span className="font-mono text-xs font-semibold">{item.number}</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="text-[13px] font-semibold text-zinc-950 dark:text-zinc-100">
                  {item.number}. {item.title}
                </p>
                {item.badge && (
                  <span className="rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10.5px] font-medium text-zinc-600 dark:border-white/[0.10] dark:bg-white/[0.05] dark:text-zinc-300">
                    {item.badge}
                  </span>
                )}
              </div>
              {item.description && (
                <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                  {item.description}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Unified Widget Dispatcher ----------

export function GenerativeWidget({
  kind,
  data,
}: {
  kind: WidgetFenceKind;
  data: Record<string, unknown>;
}) {
  switch (kind) {
    case "diagram":
      return <DiagramWidget data={data} />;
    case "calculator":
      return <CalculatorWidget data={data} />;
    case "chart":
      return <ChartWidget data={data} />;
    case "timeline":
      return <TimelineWidget data={data} />;
    case "checklist":
      return <ChecklistWidget data={data} />;
    case "cards":
      return <CardsWidget data={data} />;
    case "kpi":
      return <KpiWidget data={data} />;
    case "comparison":
      return <ComparisonWidget data={data} />;
    case "proscons":
      return <ProsConsWidget data={data} />;
    case "accordion":
      return <AccordionWidget data={data} />;
    case "tabs":
      return <TabsWidget data={data} />;
    case "steps":
      return <StepsWidget data={data} />;
    case "quiz":
      return <QuizWidget data={data} />;
    case "flashcards":
      return <FlashcardsWidget data={data} />;
    case "tree":
      return <TreeWidget data={data} />;
    case "kanban":
      return <KanbanWidget data={data} />;
    case "callout":
      return <CalloutWidget data={data} />;
    case "radial":
      return <RadialWidget data={data} />;
  }
}

export function WidgetLoadingCard({ kind }: { kind: string }) {
  const labels: Record<string, string> = {
    diagram: "Building architecture diagram…",
    calculator: "Building interactive calculator…",
    chart: "Generating chart & metrics…",
    timeline: "Building roadmap timeline…",
    checklist: "Preparing interactive checklist…",
    cards: "Formatting structured breakdown…",
    kpi: "Building KPI scoreboard…",
    comparison: "Building comparison matrix…",
    proscons: "Analyzing pros & cons…",
    accordion: "Organizing interactive Q&A…",
    tabs: "Preparing multi-tab breakdown…",
    steps: "Building step-by-step playbook…",
    quiz: "Creating interactive knowledge check…",
    flashcards: "Preparing study flashcards…",
    tree: "Building hierarchy explorer…",
    kanban: "Organizing action board…",
    callout: "Highlighting key takeaway…",
    radial: "Generating distribution breakdown…",
  };
  return (
    <div className="flex items-center gap-2.5 rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-50/70 px-4 py-3 text-xs text-zinc-500 dark:border-white/[0.08] dark:bg-[#141417] dark:text-zinc-400">
      <Loader2 className="h-3.5 w-3.5 animate-spin" />
      <span>{labels[kind] ?? "Rendering interactive visual…"}</span>
    </div>
  );
}
