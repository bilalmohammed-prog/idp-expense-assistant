"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { TrendingUp } from "lucide-react";
import { type Cuts, type Goal, type Model, formatDay, orderGoals, simulate } from "@/lib/finance/engine";
import { ForecastChart } from "./forecast-chart";
import { CardHeading, card, inr } from "./shared";

const gap = (days: number) => (days >= 60 ? `${Math.round(days / 30.44)} months` : `${days} ${days === 1 ? "day" : "days"}`);

export function TimeMachine({ model, goals }: { model: Model; goals: Goal[] }) {
  const [cuts, setCuts] = useState<Cuts>({});
  const smooth = useDeferredValue(cuts);
  const ordered = useMemo(() => orderGoals(goals), [goals]);
  const baseline = useMemo(() => simulate(model, ordered), [model, ordered]);
  const changed = Object.values(smooth).some((v) => v > 0);
  const forecast = useMemo(() => (changed ? simulate(model, ordered, { cuts: smooth }) : baseline), [model, ordered, smooth, changed, baseline]);
  const sliders = model.categories.filter((c) => !c.fixed && c.monthly >= 100).sort((a, b) => b.monthly - a.monthly);
  const saved = sliders.reduce((s, c) => s + c.monthly * (cuts[c.name] ?? 0), 0);

  return (
    <section className={`${card} space-y-6`}>
      <CardHeading icon={<TrendingUp className="w-5 h-5" />} title="Money you will have free">
        What is left after bills, savings and daily spending, played out 400 times from how you really spend.
      </CardHeading>
      <ForecastChart today={model.today} forecast={forecast} baseline={baseline} changed={changed} />

      <div className="grid lg:grid-cols-2 gap-8">
        <div className="space-y-4">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-bold">What if you spent less?</h3>
            {saved > 0 && (
              <button type="button" onClick={() => setCuts({})} className="text-sm font-semibold underline underline-offset-2 cursor-pointer">Reset</button>
            )}
          </div>
          {sliders.length === 0 && <p className="text-sm text-muted-foreground">Add some expenses and sliders for each category will appear here.</p>}
          {sliders.map((c) => {
            const cut = cuts[c.name] ?? 0;
            return (
              <label key={c.name} className="block space-y-1">
                <span className="flex justify-between gap-3 text-sm">
                  <span className="font-semibold">{c.name}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {inr(c.monthly * (1 - cut))} a month{cut > 0 && ` (${Math.round(cut * 100)}% less)`}
                  </span>
                </span>
                <input
                  type="range" min={0} max={80} step={5}
                  value={Math.round(cut * 100)}
                  onChange={(e) => setCuts({ ...cuts, [c.name]: Number(e.target.value) / 100 })}
                  aria-valuetext={`${Math.round(cut * 100)}% less`}
                  className="w-full h-6 cursor-pointer"
                  style={{ accentColor: "var(--viz-line)" }}
                />
              </label>
            );
          })}
          {saved > 0 && <p className="text-sm font-semibold">That frees up about {inr(saved)} a month.</p>}
        </div>

        <div className="space-y-3">
          <h3 className="font-bold">When you reach each goal</h3>
          {ordered.length === 0 && <p className="text-sm text-muted-foreground">Add a goal on the Home page to see when you can afford it.</p>}
          <ul className="space-y-3">
            {forecast.goals.map((g, i) => {
              const before = baseline.goals[i].day;
              const sooner = g.day !== null && before !== null ? before - g.day : 0;
              return (
                <li key={g.id} className="p-4 rounded-xl bg-muted/30 border border-border/40">
                  <div className="flex justify-between gap-3 text-sm">
                    <span className="font-semibold min-w-0 truncate">{g.name}</span>
                    <span className="text-muted-foreground tabular-nums">{inr(g.target)}</span>
                  </div>
                  <p className="text-xl font-bold tracking-tight mt-1" aria-live="polite">
                    {g.day === null ? "Not in the next year or so" : g.day <= model.today ? "You can buy it now" : formatDay(g.day)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {sooner > 0 && <span className="font-semibold text-foreground">{gap(sooner)} sooner. </span>}
                    {g.day !== null && before === null && <span className="font-semibold text-foreground">Now within reach. </span>}
                    {g.onTime !== null && `${Math.round(g.onTime * 100)}% chance by ${formatDay(Math.floor(Date.parse(g.deadline!) / 86_400_000))}.`}
                    {g.onTime === null && g.early !== null && g.late !== null && g.early !== g.late && `Likely between ${formatDay(g.early)} and ${formatDay(g.late)}.`}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {model.observedDays < 30
          ? `Based mostly on your setup numbers, because there are only ${model.observedDays} days of expenses so far. It gets more accurate as you log more.`
          : `Based on ${model.observedDays} days of your expenses. It assumes your salary arrives every payday.`}
        {model.oneOffs.length > 0 && ` Large one-off purchases (${model.oneOffs.map((e) => e.item).join(", ")}) are not expected to repeat.`}
      </p>
    </section>
  );
}
