"use client";

import { useState, type FormEvent } from "react";
import { CircleAlert, CircleCheck, CircleX, ShoppingBag } from "lucide-react";
import { type Affordability, type Goal, type Model, checkAffordability, formatDay } from "@/lib/finance/engine";
import { CardHeading, card, field, inr, primaryButton } from "./shared";

const LOOK = {
  yes: { icon: CircleCheck, title: "Yes, go for it", color: "text-emerald-600 dark:text-emerald-400" },
  careful: { icon: CircleAlert, title: "You can, but there is a catch", color: "text-amber-600 dark:text-amber-400" },
  no: { icon: CircleX, title: "Not right now", color: "text-red-600 dark:text-red-400" },
};

export function Afford({ model, goals }: { model: Model; goals: Goal[] }) {
  const [item, setItem] = useState("");
  const [amount, setAmount] = useState("");
  const [result, setResult] = useState<{ item: string; amount: number; answer: Affordability } | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = Number(amount);
    if (value > 0) setResult({ item: item.trim() || "This", amount: value, answer: checkAffordability(model, goals, value) });
  };
  const look = result && LOOK[result.answer.verdict];

  return (
    <section className={`${card} space-y-5`}>
      <CardHeading icon={<ShoppingBag className="w-5 h-5" />} title="Can I afford this?">
        See what a purchase today does to your goals.
      </CardHeading>
      <form onSubmit={submit} className="space-y-3">
        <input value={item} onChange={(e) => setItem(e.target.value)} placeholder="What is it? (optional)" aria-label="What is it?" maxLength={60} className={field} />
        <div className="flex gap-3">
          <input type="number" min="1" step="any" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Price (₹)" aria-label="Price in rupees" className={field} />
          <button type="submit" className={primaryButton}>Check</button>
        </div>
      </form>
      {result && look && (
        <div className="space-y-3" role="status">
          <div className="flex gap-3">
            <look.icon className={`w-6 h-6 flex-shrink-0 ${look.color}`} />
            <div>
              <p className="font-bold">{look.title}</p>
              <p className="text-sm text-muted-foreground">{result.item} for {inr(result.amount)}. {result.answer.reason}</p>
            </div>
          </div>
          <ul className="text-sm divide-y divide-border/60 border-t border-border/60">
            {result.answer.goals.map((g) => (
              <li key={g.id} className="py-2 flex justify-between gap-3">
                <span className="font-semibold min-w-0 truncate">{g.name}</span>
                <span className="text-right text-muted-foreground">
                  {g.after === null ? "pushed out of sight" : g.delayDays ? `${g.delayDays} days later, ${formatDay(g.after)}` : "no delay"}
                  {g.missesDeadline && ", likely misses its date"}
                </span>
              </li>
            ))}
            <li className="py-2 flex justify-between gap-3">
              <span className="font-semibold">Free money left</span>
              <span className="tabular-nums text-muted-foreground">{inr(result.answer.freeAfter)}</span>
            </li>
          </ul>
        </div>
      )}
    </section>
  );
}
