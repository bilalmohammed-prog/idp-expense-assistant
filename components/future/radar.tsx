"use client";

import { useMemo } from "react";
import { Eye, Lightbulb, Radar as RadarIcon, TriangleAlert } from "lucide-react";
import { type Expense, type Model, simulate } from "@/lib/finance/engine";
import { findInsights } from "@/lib/finance/insights";
import { CardHeading, card } from "./shared";

const ICONS = { alert: TriangleAlert, watch: Eye, info: Lightbulb };

export function Radar({ model, expenses }: { model: Model; expenses: Expense[] }) {
  const insights = useMemo(() => findInsights(model, expenses, simulate(model, [], { bands: false })), [model, expenses]);
  return (
    <section className={`${card} space-y-5`}>
      <CardHeading icon={<RadarIcon className="w-5 h-5" />} title="Behaviour radar">
        Patterns in how you spend.
      </CardHeading>
      {insights.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {model.observedDays < 60 ? "Nothing stands out yet. Most patterns need about two months of expenses to show up." : "Nothing unusual. Your spending is steady."}
        </p>
      ) : (
        <ul className="grid md:grid-cols-2 gap-x-8 gap-y-5">
          {insights.map((i) => {
            const Icon = ICONS[i.tone];
            return (
              <li key={i.id} className="flex gap-3">
                <Icon className={`w-5 h-5 flex-shrink-0 mt-0.5 ${i.tone === "alert" ? "text-red-600 dark:text-red-400" : "text-muted-foreground"}`} />
                <div className="min-w-0">
                  <p className="font-semibold text-sm">{i.title}</p>
                  <p className="text-sm text-muted-foreground">{i.detail}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
