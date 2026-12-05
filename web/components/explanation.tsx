"use client";

import { fillExplanation } from "@/lib/explain";
import type { WaterfallStep } from "@/lib/types";
import { AiIcon } from "./icons";
import { cx, Tooltip } from "./ui";

/** "Explained by AI" header: the AI wrote the words; the numbers are the engine's. */
export function AiByline({ className }: { className?: string }) {
  return (
    <p className={cx("flex items-center gap-1.5 text-[12px] text-muted", className)}>
      <AiIcon size={14} className="text-blue" />
      <span className="font-medium text-body">Explained by AI</span>
      <span>· every number comes from the engine</span>
    </p>
  );
}

/**
 * The explanation sentence with each engine number as a chip.
 * Hovering a chip reports its waterfall step (so the drawer can light that bar).
 */
export function Explanation({
  template,
  steps,
  targetPct,
  lang,
  onHover,
  className,
}: {
  template: string;
  steps: WaterfallStep[];
  targetPct: number;
  lang: "en" | "id";
  onHover?: (step: string | null) => void;
  className?: string;
}) {
  const parts = fillExplanation(template, steps, targetPct, lang);
  return (
    // key on the language so a switch crossfades (blur settle) instead of snapping
    <p key={lang} className={cx("animate-settle text-[15px] leading-[1.75] text-body", className)}>
      {parts.map((p, i) =>
        "token" in p ? (
          <Tooltip key={i} content={p.step ? `From the engine: ${p.step}` : "From the engine"}>
          <span
            onMouseEnter={() => onHover?.(p.step ?? null)}
            onMouseLeave={() => onHover?.(null)}
            className={cx(
              "mx-0.5 inline-flex h-[22px] translate-y-[-1px] items-center rounded-[6px] border px-1.5 align-middle text-[13px] font-medium tabular-nums transition-colors duration-160",
              p.negative ? "border-loss/20 bg-loss-bg text-loss" : "border-hairline bg-wash text-ink",
              onHover && p.step && "cursor-default hover:border-blue/40 hover:bg-blue-soft hover:text-blue",
            )}
          >
            {p.value}
          </span>
          </Tooltip>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </p>
  );
}
