"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { type Forecast, formatDay } from "@/lib/finance/engine";
import { inr } from "./shared";

const HEIGHT = 320;
const PAD = { top: 16, right: 16, bottom: 28, left: 52 };

const compact = (v: number) => {
  const a = Math.abs(v);
  const text = a >= 1e7 ? `${+(a / 1e7).toFixed(1)}Cr` : a >= 1e5 ? `${+(a / 1e5).toFixed(1)}L` : a >= 1e3 ? `${+(a / 1e3).toFixed(1)}K` : `${a}`;
  return `${v < 0 ? "-" : ""}₹${text}`;
};
function niceTicks(lo: number, hi: number) {
  const raw = (hi - lo) / 5 || 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step; v += step) out.push(Math.round(v));
  return out;
}
const monthLabel = (day: number, withYear: boolean) =>
  new Date(day * 86_400_000).toLocaleDateString("en-IN", { month: "short", ...(withYear && { year: "numeric" }), timeZone: "UTC" });

/** Free money over time: likely range, typical line, and a line per goal. */
export function ForecastChart({ today, forecast, baseline, changed }: {
  today: number;
  forecast: Forecast;
  baseline: Forecast;
  changed: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const lastGoal = Math.max(0, ...baseline.goals.map((g) => (g.late ?? today + baseline.horizon) - today));
  const days = Math.min(forecast.horizon, Math.max(180, lastGoal + 30));
  const upTo = (xs: number[]) => xs.slice(0, days + 1);
  // The scale comes from the baseline too, so the picture doesn't jump while sliding.
  const ticks = niceTicks(
    Math.min(0, ...upTo(forecast.p10), ...upTo(baseline.p10)),
    Math.max(1000, ...upTo(forecast.p90), ...upTo(baseline.p90)),
  );
  const lo = ticks[0], hi = ticks.at(-1)!;
  const x = (t: number) => PAD.left + (t / days) * Math.max(0, width - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * (HEIGHT - PAD.top - PAD.bottom);
  const line = (xs: number[]) => upTo(xs).map((v, t) => `${t ? "L" : "M"}${x(t).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const band =
    line(forecast.p90) +
    upTo(forecast.p10).map((v, t) => `L${x(t).toFixed(1)},${y(v).toFixed(1)}`).reverse().join("") + "Z";

  const months: number[] = [];
  for (let t = 1; t <= days; t++) if (new Date((today + t) * 86_400_000).getUTCDate() === 1) months.push(t);
  const every = Math.max(1, Math.ceil((months.length * 52) / Math.max(1, width - PAD.left)));
  // Labels sit on their line; one that would touch the label below moves beside it.
  let rowEnd = 0, lastY = Infinity;
  const goals = forecast.goals.filter((g) => g.cumulative <= hi).map((g) => {
    const label = `${g.name.length > 20 ? `${g.name.slice(0, 19)}…` : g.name} ${inr(g.target)}`;
    const labelX = lastY - y(g.cumulative) < 18 ? rowEnd : PAD.left + 6;
    rowEnd = labelX + label.length * 7.2 + 12;
    lastY = y(g.cumulative);
    return { ...g, label, labelX, labelFits: rowEnd <= width - PAD.right };
  });

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const t = Math.round(((px - PAD.left) / (width - PAD.left - PAD.right)) * days);
    setHover(Math.min(days, Math.max(0, t)));
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowRight: 7, ArrowLeft: -7 }[e.key];
    if (!step) return;
    e.preventDefault();
    setHover((h) => Math.min(days, Math.max(0, (h ?? 0) + step)));
  };
  const reached = hover === null ? [] : forecast.goals.filter((g) => g.day !== null && g.day <= today + hover);

  return (
    <div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground mb-2">
        <span className="flex items-center gap-1.5">
          <span className="w-4 h-0.5 rounded" style={{ background: "var(--viz-line)" }} />
          {changed ? "With your changes" : "Typical outcome"}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-4 h-3 rounded-sm opacity-15 dark:opacity-30" style={{ background: "var(--viz-line)" }} />
          Likely range (8 in 10 futures)
        </span>
        {changed && (
          <span className="flex items-center gap-1.5">
            <span className="w-4 h-0.5 rounded" style={{ background: "var(--viz-muted)" }} />
            As you spend now
          </span>
        )}
      </div>
      <div ref={box} className="relative" style={{ height: HEIGHT }}>
        {width > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            tabIndex={0}
            aria-label="Forecast of the money you have free for goals. Use the left and right arrow keys to read values, or open the table below."
            className="block touch-pan-y rounded-lg focus-visible:outline-2 focus-visible:outline-ring"
            onPointerMove={move}
            onPointerLeave={() => setHover(null)}
            onKeyDown={key}
            onBlur={() => setHover(null)}
          >
            {ticks.map((v) => (
              <g key={v}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} stroke={v === 0 ? "var(--viz-muted)" : "var(--viz-grid)"} />
                <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">{compact(v)}</text>
              </g>
            ))}
            {months.filter((_, i) => i % every === 0).map((t, i) => (
              <text key={t} x={x(t)} y={HEIGHT - 8} textAnchor="middle" className="fill-muted-foreground text-[11px]">
                {monthLabel(today + t, i === 0 || new Date((today + t) * 86_400_000).getUTCMonth() === 0)}
              </text>
            ))}
            <path d={band} fill="var(--viz-line)" className="opacity-15 dark:opacity-30" />
            {goals.map((g) => (
              <line key={g.id} x1={PAD.left} x2={width - PAD.right} y1={y(g.cumulative)} y2={y(g.cumulative)} className="stroke-muted-foreground" strokeWidth={1.5} strokeDasharray="6 4" />
            ))}
            {changed && <path d={line(baseline.p50)} fill="none" stroke="var(--viz-muted)" strokeWidth={2} strokeLinejoin="round" />}
            <path d={line(forecast.p50)} fill="none" stroke="var(--viz-line)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {goals.map((g) => g.day !== null && g.day - today <= days && (
              <circle key={g.id} cx={x(g.day - today)} cy={y(g.cumulative)} r={5} fill="var(--viz-line)" className="stroke-card" strokeWidth={2} />
            ))}
            {goals.map((g) => g.labelFits && (
              <text key={g.id} x={g.labelX} y={y(g.cumulative) - 6} className="fill-foreground stroke-card text-xs font-semibold" strokeWidth={4} paintOrder="stroke">{g.label}</text>
            ))}
            {hover !== null && (
              <g pointerEvents="none">
                <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={HEIGHT - PAD.bottom} className="stroke-muted-foreground" />
                <circle cx={x(hover)} cy={y(forecast.p50[hover])} r={4} fill="var(--viz-line)" className="stroke-card" strokeWidth={2} />
              </g>
            )}
          </svg>
        )}
        {hover !== null && width > 0 && (
          <div
            className="absolute top-2 z-10 w-52 pointer-events-none rounded-xl border border-border bg-popover text-popover-foreground shadow-md p-3 text-xs space-y-1"
            style={{ left: Math.max(0, Math.min(width - 208, x(hover) + (x(hover) > width / 2 ? -220 : 12))) }}
          >
            <p className="text-muted-foreground">{formatDay(today + hover)}</p>
            <p><span className="text-sm font-bold">{inr(forecast.p50[hover])}</span> typical</p>
            <p><span className="font-semibold">{inr(forecast.p10[hover])} to {inr(forecast.p90[hover])}</span> likely</p>
            {changed && <p><span className="font-semibold">{inr(baseline.p50[hover])}</span> as you spend now</p>}
            {reached.length > 0 && <p className="pt-1 border-t border-border">Enough for {reached.map((g) => g.name).join(", ")}</p>}
          </div>
        )}
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground w-fit">Show as a table</summary>
        <div className="overflow-x-auto mt-2">
          <table className="w-full text-left tabular-nums">
            <thead className="text-xs text-muted-foreground">
              <tr><th className="py-1.5 pr-4 font-semibold">Date</th><th className="pr-4 font-semibold">Low</th><th className="pr-4 font-semibold">Typical</th><th className="font-semibold">High</th></tr>
            </thead>
            <tbody>
              {[0, ...months].map((t) => (
                <tr key={t} className="border-t border-border/60">
                  <td className="py-1.5 pr-4">{t === 0 ? "Today" : formatDay(today + t)}</td>
                  <td className="pr-4">{inr(forecast.p10[t])}</td><td className="pr-4">{inr(forecast.p50[t])}</td><td>{inr(forecast.p90[t])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
