"use client";

import { useMemo, useState } from "react";
import { Check, Route } from "lucide-react";
import { CONFIDENCE, type Goal, type Model, formatDay, planGoals } from "@/lib/finance/engine";
import { type Limit, send } from "@/lib/finance/use-finance";
import { CardHeading, card, inr, primaryButton } from "./shared";

export const cutsToLimits = (cuts: { category: string; to: number }[]): Limit[] =>
  cuts.map((c) => ({ category: c.category, monthly_limit: Math.round(c.to) }));

export function Autopilot({ model, goals, limits, isSample, onSaved }: {
  model: Model;
  goals: Goal[];
  limits: Limit[];
  isSample: boolean;
  onSaved: () => Promise<void>;
}) {
  const plan = useMemo(() => planGoals(model, goals), [model, goals]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (method: "PUT" | "DELETE") => {
    setBusy(true);
    const problem = await send("/api/budgets", method, method === "PUT" ? { limits: cutsToLimits(plan.cuts) } : undefined);
    if (!problem) await onSaved();
    setError(problem);
    setBusy(false);
  };
  const saves = plan.cuts.reduce((s, c) => s + c.saves, 0);
  const late = plan.goals.filter((g) => !g.achievable);

  return (
    <section className={`${card} space-y-5`}>
      <CardHeading icon={<Route className="w-5 h-5" />} title="Goal Autopilot">
        The smallest trims that get your goals done in time.
      </CardHeading>
      {goals.length === 0 ? (
        <p className="text-sm text-muted-foreground">Add a goal on the Home page and a plan will appear here.</p>
      ) : (
        <>
          <p className="font-semibold">
            {plan.mode === "none" && "You are on track. No need to cut anything."}
            {plan.mode === "trim" && `Trim ${inr(saves)} a month${late.length ? "" : ` and every goal has at least a ${CONFIDENCE * 100}% chance of being on time`}.`}
            {plan.mode === "gentle" && `Your goals have no dates, so here is a light trim of ${inr(saves)} a month to get there sooner.`}
          </p>
          {late.length > 0 && (
            <p className="text-sm">
              {late.map((g) => g.name).join(" and ")} can&apos;t make {late.length === 1 ? "its date" : "their dates"}, even with the biggest sensible trims, so {late.length === 1 ? "it goes" : "they go"} last. Try a later date or a lower price.
            </p>
          )}
          {plan.cuts.length > 0 && (
            <ul className="text-sm divide-y divide-border/60 border-y border-border/60">
              {plan.cuts.map((c) => (
                <li key={c.category} className="py-2 flex justify-between gap-3">
                  <span className="font-semibold">{c.category}</span>
                  <span className="tabular-nums text-muted-foreground">{inr(c.from)} to <span className="text-foreground font-semibold">{inr(c.to)}</span> a month</span>
                </li>
              ))}
            </ul>
          )}
          <ol className="space-y-2 text-sm">
            {plan.goals.map((g, i) => (
              <li key={g.id} className="flex justify-between gap-3">
                <span className="min-w-0 truncate"><span className="text-muted-foreground tabular-nums">{i + 1}.</span> <span className="font-semibold">{g.name}</span></span>
                <span className="text-right text-muted-foreground">
                  {g.day === null ? "Not in the next year or so" : formatDay(g.day)}
                  {g.day !== null && g.before !== null && g.before > g.day && `, was ${formatDay(g.before)}`}
                </span>
              </li>
            ))}
          </ol>
          {plan.cuts.length > 0 && (
            <button type="button" disabled={busy || isSample} onClick={() => save("PUT")} className={`${primaryButton} w-full`}>
              <Check className="w-4 h-4" />
              {isSample ? "Saving is off for sample data" : limits.length ? "Replace my limits with this plan" : "Use this plan"}
            </button>
          )}
        </>
      )}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      {limits.length > 0 && (
        <div className="space-y-3 pt-4 border-t border-border">
          <div className="flex justify-between gap-3">
            <h3 className="font-bold">Your limits since payday</h3>
            <button type="button" disabled={busy} onClick={() => save("DELETE")} className="text-sm font-semibold underline underline-offset-2 cursor-pointer">Remove</button>
          </div>
          {limits.map((l) => {
            const spent = model.categories.find((c) => c.name === l.category)?.spentThisCycle ?? 0;
            const over = spent > l.monthly_limit;
            return (
              <div key={l.category} className="space-y-1">
                <div className="flex justify-between gap-3 text-sm">
                  <span className="font-semibold">{l.category}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {inr(spent)} of {inr(l.monthly_limit)}{over && <span className="font-semibold text-foreground">, over by {inr(spent - l.monthly_limit)}</span>}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-muted overflow-hidden">
                  <div className={`h-full rounded-full ${over ? "bg-red-500" : "bg-primary"}`} style={{ width: `${l.monthly_limit ? Math.min(100, (spent / l.monthly_limit) * 100) : 100}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
