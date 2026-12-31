import { type Expense, type Forecast, type Model, canonicalCategory, cycleStartOf, dayOf, formatDay, isWeekend, median } from "./engine";

export type Insight = {
  id: string;
  tone: "alert" | "watch" | "info";
  title: string;
  detail: string;
};
const rupees = (v: number) => `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(v)}`;
const total = (xs: Expense[]) => xs.reduce((s, e) => s + e.amount, 0);

/** Patterns worth telling the user about. Each needs enough data and a big enough effect. */
export function findInsights(model: Model, expenses: Expense[], forecast: Forecast): Insight[] {
  const { today, wallet, observedDays } = model;
  const out: Insight[] = [];
  const { probability, day } = forecast.runOut;
  if (probability >= 0.2 && day !== null) {
    out.push({
      id: "runout", tone: "alert",
      title: `You could run out of money around ${formatDay(day)}`,
      detail: `${Math.round(probability * 100)}% of simulated futures hit zero before your next payday on ${formatDay(model.nextPayday)}.`,
    });
  }

  const from = today - observedDays + 1;
  const oneOffs = new Set(model.oneOffs);
  const daily = expenses.filter((e) => {
    const d = dayOf(e.created_at);
    return d >= from && d <= today && canonicalCategory(e.category) !== "Bills" && !oneOffs.has(e);
  });
  const days = Array.from({ length: observedDays }, (_, i) => from + i);
  const perDay = (match: (d: number) => boolean) => {
    const n = days.filter(match).length;
    return n ? total(daily.filter((e) => match(dayOf(e.created_at)))) / n : 0;
  };

  if (observedDays >= 60) {
    const justPaid = (d: number) => d - cycleStartOf(d, wallet.salary_day) < 5;
    const a = perDay(justPaid), b = perDay((d) => !justPaid(d));
    if (b > 0 && a / b >= 1.3) {
      out.push({
        id: "payday", tone: "watch",
        title: `You spend ${(a / b).toFixed(1)}x more in the 5 days after payday`,
        detail: `About ${rupees(a)} a day against ${rupees(b)} the rest of the month, not counting bills.`,
      });
    }
  }
  if (observedDays >= 28) {
    const a = perDay(isWeekend), b = perDay((d) => !isWeekend(d));
    if (b > 0 && a / b >= 1.4) {
      out.push({
        id: "weekend", tone: "info",
        title: `Weekends cost you ${(a / b).toFixed(1)}x a weekday`,
        detail: `About ${rupees(a)} on a weekend day against ${rupees(b)} on a weekday.`,
      });
    }
  }
  if (observedDays >= 60) {
    const between = (c: string, lo: number, hi: number) =>
      total(daily.filter((e) => canonicalCategory(e.category) === c && dayOf(e.created_at) > lo && dayOf(e.created_at) <= hi));
    const rising = model.categories
      .filter((c) => !c.fixed)
      .map((c) => ({ name: c.name, now: between(c.name, today - 30, today), prev: between(c.name, today - 60, today - 30) }))
      .filter((r) => r.prev > 0 && r.now / r.prev >= 1.25 && r.now - r.prev >= 500)
      .sort((x, y) => y.now - y.prev - (x.now - x.prev))[0];
    if (rising) {
      out.push({
        id: "rising", tone: "watch",
        title: `${rising.name} is up ${Math.round((rising.now / rising.prev - 1) * 100)}% in the last 30 days`,
        detail: `${rupees(rising.now)}, compared with ${rupees(rising.prev)} in the 30 days before.`,
      });
    }
  }

  const byCategory = new Map<string, Expense[]>();
  for (const e of expenses) {
    const c = canonicalCategory(e.category);
    byCategory.set(c, [...(byCategory.get(c) ?? []), e]);
  }
  const unusual = [...byCategory.entries()]
    .filter(([c, rows]) => c !== "Bills" && rows.length >= 8)
    .flatMap(([c, rows]) => {
      const amounts = rows.map((r) => r.amount);
      const m = median(amounts);
      const spread = median(amounts.map((a) => Math.abs(a - m)));
      return rows
        .filter((r) => dayOf(r.created_at) > today - 30 && r.amount >= 3 * m && r.amount > m + 5 * spread)
        .map((r) => ({ r, c, m }));
    })
    .sort((x, y) => y.r.amount - x.r.amount)[0];
  if (unusual) {
    out.push({
      id: "unusual", tone: "info",
      title: `"${unusual.r.item}" was unusually big for ${unusual.c}`,
      detail: `${rupees(unusual.r.amount)} on ${formatDay(dayOf(unusual.r.created_at))}. Your typical ${unusual.c} expense is ${rupees(unusual.m)}.`,
    });
  }

  const byItem = new Map<string, Expense[]>();
  for (const e of expenses) {
    const k = e.item.trim().toLowerCase();
    byItem.set(k, [...(byItem.get(k) ?? []), e]);
  }
  const repeating = [...byItem.values()].flatMap((rows) => {
    if (rows.length < 3) return [];
    const s = [...rows].sort((a, b) => dayOf(a.created_at) - dayOf(b.created_at));
    const gaps = s.slice(1).map((e, i) => dayOf(e.created_at) - dayOf(s[i].created_at));
    const amount = median(s.map((e) => e.amount));
    const monthly = gaps.every((g) => g >= 25 && g <= 35) && s.every((e) => Math.abs(e.amount - amount) <= 0.15 * amount);
    const last = dayOf(s.at(-1)!.created_at);
    return monthly && last >= today - 35 ? [{ item: s[0].item, amount }] : [];
  });
  if (repeating.length) {
    out.push({
      id: "repeating", tone: "info",
      title: `${repeating.length} ${repeating.length === 1 ? "payment repeats" : "payments repeat"} every month`,
      detail: `${repeating.map((r) => `${r.item} (${rupees(r.amount)})`).join(", ")}. That is ${rupees(repeating.reduce((s, r) => s + r.amount, 0) * 12)} a year.`,
    });
  }
  return out;
}
