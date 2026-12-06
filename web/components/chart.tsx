"use client";

/**
 * Chart primitives in the shadcn/ui pattern (ChartConfig → CSS variables, a container, a tooltip),
 * restyled to MarginProof's tokens. Charts themselves are plain Recharts v3 components.
 */
import { createContext, useContext, useSyncExternalStore } from "react";
import { ResponsiveContainer, type TooltipContentProps } from "recharts";
import { cx } from "./ui";
import { formatRpCompact } from "@/lib/format";

export type ChartConfig = Record<string, { label: string; color: string }>;

const ConfigContext = createContext<ChartConfig>({});

/** Chart colours. Series reference them as var(--color-<key>) through ChartConfig. */
export const chartColor = {
  primary: "#2b8bf2",
  secondary: "#8fc0f7",
  neutral: "#c9ccd3",
  loss: "#d93a3a",
  lossSoft: "#f2b8b8",
  review: "#c27a0e",
  safe: "#1f9d63",
} as const;

/** Shared axis / grid props so every chart reads the same. */
export const axis = { tickLine: false, axisLine: false, tickMargin: 10, fontSize: 12 } as const;
export const grid = { vertical: false, stroke: "var(--color-hairline)" } as const;
/** Percent axis tick with a true minus sign: −5%. */
export const pctTick = (v: number) => `${v < 0 ? "\u2212" : ""}${Math.abs(v)}%`;
export const rpTick = (v: number) => formatRpCompact(v);
export const motion = { animationDuration: 700, animationEasing: "ease-out" } as const;

const narrowQuery = "(max-width: 639px)";
const onNarrowChange = (cb: () => void) => {
  const m = window.matchMedia(narrowQuery);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
/** True on phone widths: charts give their category labels less room there. */
export const useNarrow = () => useSyncExternalStore(onNarrowChange, () => window.matchMedia(narrowQuery).matches, () => false);

export function ChartContainer({ config, className, children }: { config: ChartConfig; className?: string; children: React.ReactElement }) {
  const vars = Object.fromEntries(Object.entries(config).map(([k, v]) => [`--color-${k}`, v.color]));
  return (
    <ConfigContext.Provider value={config}>
      <div
        className={cx(
          "w-full text-[12px] [&_.recharts-cartesian-axis-tick_text]:fill-muted [&_.recharts-reference-line-label]:fill-muted [&_.recharts-surface]:outline-none [&_.recharts-wrapper]:outline-none",
          className,
        )}
        style={vars as React.CSSProperties}
      >
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </ConfigContext.Provider>
  );
}

/** Tooltip card: label, then one row per series with a colour bar, name and tabular value. */
export function ChartTooltipContent({
  active,
  payload,
  label,
  format = String,
  labelFormat,
}: Partial<TooltipContentProps> & { format?: (v: number) => string; labelFormat?: (label: string) => string }) {
  const config = useContext(ConfigContext);
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-[160px] rounded-panel border border-hairline bg-white px-3 py-2.5 shadow-[0_8px_24px_rgb(20_22_28/0.1)]">
      {label != null && <p className="mb-1.5 text-[12px] font-medium text-muted">{labelFormat ? labelFormat(String(label)) : String(label)}</p>}
      <div className="flex flex-col gap-1">
        {payload.map((p) => {
          const key = String(p.dataKey);
          const color = (p.payload as { fill?: string })?.fill ?? p.color ?? config[key]?.color;
          return (
            <div key={key} className="flex items-center gap-2 text-[12.5px]">
              <span className="h-2.5 w-1 shrink-0 rounded-full" style={{ background: color }} />
              <span className="text-body">{config[key]?.label ?? p.name}</span>
              <span className="num ml-auto pl-4 font-medium text-ink">{format(Number(p.value))}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ChartLegend({ config, keys }: { config: ChartConfig; keys?: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {(keys ?? Object.keys(config)).map((k) => (
        <span key={k} className="inline-flex items-center gap-1.5 text-[12px] text-muted">
          <span className="size-2 rounded-[3px]" style={{ background: config[k].color }} />
          {config[k].label}
        </span>
      ))}
    </div>
  );
}

/**
 * X-axis tick that wraps instead of colliding: splits on " · " first, otherwise balances words over two lines.
 * Use as <XAxis tick={<WrapTick />} interval={0} height={46} />.
 */
export function WrapTick(props: { x?: number; y?: number; payload?: { value: string }; perWord?: boolean }) {
  const { x = 0, y = 0, payload, perWord } = props;
  const text = String(payload?.value ?? "");
  let lines = perWord ? text.split(/ · | /) : text.includes(" · ") ? text.split(" · ") : [text];
  if (lines.length === 1 && text.length > 8 && text.includes(" ")) {
    const words = text.split(" ");
    const mid = Math.ceil(words.length / 2);
    lines = [words.slice(0, mid).join(" "), words.slice(mid).join(" ")];
  }
  return (
    <text x={x} y={y + 14} textAnchor="middle" fontSize={12} className="fill-muted">
      {lines.map((l, i) => (
        <tspan key={i} x={x} dy={i ? 14 : 0} className={i ? "" : "fill-body"}>
          {l}
        </tspan>
      ))}
    </text>
  );
}

/** Soft vertical gradient for area fills (shadcn "Area Chart - Gradient"). */
export function AreaGradient({ id, color }: { id: string; color: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="5%" stopColor={color} stopOpacity={0.32} />
      <stop offset="95%" stopColor={color} stopOpacity={0.02} />
    </linearGradient>
  );
}

/**
 * The chart card: title + description (+ an optional control, with a hairline under the header as in
 * shadcn "Area Chart - Interactive"), the chart, then a footer with the takeaway in words.
 */
export function ChartCard({
  title,
  description,
  action,
  takeaway,
  takeawayTone = "ink",
  icon: Icon,
  sub,
  className,
  delay = 0,
  children,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  takeaway?: string;
  takeawayTone?: "ink" | "loss" | "safe";
  icon?: React.ComponentType<{ size?: number; className?: string }>;
  sub?: string;
  className?: string;
  delay?: number;
  children: React.ReactNode;
}) {
  return (
    <section className={cx("flex animate-rise flex-col rounded-card border border-hairline bg-white", className)} style={{ animationDelay: `${delay}ms` }}>
      <header className={cx("flex flex-wrap items-start justify-between gap-3 px-5 pt-5", action ? "border-b border-hairline pb-4" : "pb-1")}>
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em]">{title}</h2>
          {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
        </div>
        {action}
      </header>
      <div className="flex-1 px-5 pt-4 pb-2">{children}</div>
      {(takeaway || sub) && (
        <footer className="px-5 pt-1 pb-5">
          {takeaway && (
            <p className={cx("flex items-center gap-1.5 text-[13.5px] font-medium", takeawayTone === "loss" ? "text-loss" : takeawayTone === "safe" ? "text-safe" : "text-ink")}>
              {takeaway}
              {Icon && <Icon size={15} className="shrink-0" />}
            </p>
          )}
          {sub && <p className="mt-0.5 text-[12.5px] text-muted">{sub}</p>}
        </footer>
      )}
    </section>
  );
}
