// Pure forecasting and planning maths. No I/O, so the browser (live sliders) and
// the server (AI coach) run exactly the same code and always agree on numbers.

export type Wallet = {
  balance: number;
  salary: number;
  salary_day: number;
  bills: number;
  groceries: number;
  petrol: number;
  savings: number;
  other: number;
  last_confirmed_month: string | null;
};
export type Goal = {
  id: number;
  name: string;
  target: number;
  deadline: string | null; // YYYY-MM-DD
  priority: number; // 1 high, 2 normal, 3 low
};
export type Expense = { category: string; item: string; amount: number; created_at: string };
export type Cuts = Record<string, number>; // category -> fraction removed, 0..1

const DAY_MS = 86_400_000;
const IST_MS = 5.5 * 3_600_000;
const MONTH = 30.44;
const HISTORY_DAYS = 180;
const PATHS = 400;
export const CONFIDENCE = 0.8;

// ---------- Dates (whole days, India time) ----------
export const dayOf = (v: string | number | Date) => Math.floor((new Date(v).getTime() + IST_MS) / DAY_MS);
export const dayFromIso = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DAY_MS);
export const isoOf = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
const domOf = (day: number) => new Date(day * DAY_MS).getUTCDate();
export const isWeekend = (day: number) => [0, 6].includes((day + 4) % 7); // day 0 was a Thursday
export const formatDay = (day: number) =>
  new Date(day * DAY_MS).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function cycleStartOf(day: number, salaryDay: number) {
  let d = day;
  while (domOf(d) !== salaryDay) d--;
  return d;
}
function nextPaydayAfter(day: number, salaryDay: number) {
  let d = day + 1;
  while (domOf(d) !== salaryDay) d++;
  return d;
}

// ---------- Setup amounts <-> expense categories ----------
type Bucket = "bills" | "groceries" | "petrol" | "other";
const BUCKETS: { key: Bucket; category: string; names: string[] }[] = [
  { key: "bills", category: "Bills", names: ["bills", "bill", "rent", "utilities"] },
  { key: "groceries", category: "Food", names: ["food", "groceries", "grocery"] },
  { key: "petrol", category: "Travel", names: ["travel", "petrol", "fuel", "transport"] },
  { key: "other", category: "Others", names: ["others", "other"] },
];
export function canonicalCategory(name: string) {
  const n = name.trim().toLowerCase();
  return BUCKETS.find((b) => b.names.includes(n))?.category ?? name.trim();
}

const FLEX: Record<string, number> = { bills: 0, food: 0.25, travel: 0.2, others: 0.3, shopping: 0.5, entertainment: 0.5 };
/** The most we would ever ask someone to trim from a category. */
export const maxCut = (category: string) => FLEX[category.toLowerCase()] ?? 0.3;

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export function median(xs: number[]) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Spending since the last payday, per category. */
export function spentThisCycle(expenses: Expense[], salaryDay: number, today: number) {
  const start = cycleStartOf(today, salaryDay);
  const out: Record<string, number> = {};
  for (const e of expenses) {
    const d = dayOf(e.created_at);
    if (d < start || d > today) continue;
    const c = canonicalCategory(e.category);
    out[c] = (out[c] ?? 0) + e.amount;
  }
  return out;
}

/**
 * Money still to hold back until the next payday. Commitments already paid this
 * cycle left the wallet when they were logged, so they must not be held twice.
 */
export function heldBack(wallet: Wallet, expenses: Expense[], today: number) {
  const spent = spentThisCycle(expenses, wallet.salary_day, today);
  return wallet.savings + sum(BUCKETS.map((b) => Math.max(0, wallet[b.key] - (spent[b.category] ?? 0))));
}

// ---------- Behaviour model ----------
export type CategoryModel = {
  name: string;
  monthly: number; // expected spend per month
  fixed: boolean; // paid once per cycle rather than day to day
  spentThisCycle: number;
};
export type Model = {
  today: number;
  wallet: Wallet;
  categories: CategoryModel[];
  observedDays: number;
  /** 0 = running purely on setup numbers, towards 1 = purely on real behaviour. */
  learned: number;
  salaryPending: boolean;
  nextPayday: number;
  oneOffs: Expense[];
  // internals used by simulate()
  hist: number[][];
  pools: number[][];
  prior: number[];
  weight: number[];
  stratumMean: number[][];
  billOffset: number;
};

/** One-off purchases (a phone, a flight) would otherwise be forecast to repeat. */
function splitOneOffs(expenses: Expense[], salary: number) {
  const byCat = new Map<string, number[]>();
  for (const e of expenses) {
    const c = canonicalCategory(e.category);
    byCat.set(c, [...(byCat.get(c) ?? []), e.amount]);
  }
  const oneOffs: Expense[] = [];
  const regular = expenses.filter((e) => {
    const c = canonicalCategory(e.category);
    const amounts = byCat.get(c)!;
    const isOneOff =
      c !== "Bills" && amounts.length >= 5 && e.amount > 10 * median(amounts) && e.amount > 0.15 * salary;
    if (isOneOff) oneOffs.push(e);
    return !isOneOff;
  });
  return { regular, oneOffs };
}

export function buildModel(wallet: Wallet, allExpenses: Expense[], today: number): Model {
  const inWindow = allExpenses.filter((e) => {
    const d = dayOf(e.created_at);
    return e.amount > 0 && d <= today && d > today - HISTORY_DAYS;
  });
  const { regular, oneOffs } = splitOneOffs(inWindow, wallet.salary);
  const first = inWindow.length ? Math.min(...inWindow.map((e) => dayOf(e.created_at))) : today;
  const observedDays = inWindow.length ? today - first + 1 : 0;
  const learned = observedDays / (observedDays + 30);

  const priorOf: Record<string, number> = {};
  for (const b of BUCKETS) if (wallet[b.key] > 0) priorOf[b.category] = wallet[b.key];
  const names = [...new Set([...Object.keys(priorOf), ...regular.map((e) => canonicalCategory(e.category))])].sort();
  const spent = spentThisCycle(allExpenses, wallet.salary_day, today);

  const hist = Array.from({ length: observedDays }, () => names.map(() => 0));
  for (const e of regular) hist[dayOf(e.created_at) - first][names.indexOf(canonicalCategory(e.category))] += e.amount;

  // Days are sampled from similar days: weekday/weekend, and just-paid/rest of month.
  const stratum = (d: number) => (isWeekend(d) ? 1 : 0) + (d - cycleStartOf(d, wallet.salary_day) < 5 ? 2 : 0);
  const all = hist.map((_, i) => i);
  const pools = [0, 1, 2, 3].map((s) => {
    const p = all.filter((i) => stratum(first + i) === s);
    return p.length >= 5 ? p : all;
  });

  // Bills: a whole month's amount at once, learned from complete pay cycles.
  const bi = names.indexOf("Bills");
  const billRows = regular.filter((e) => canonicalCategory(e.category) === "Bills");
  const cycles = new Map<number, number>();
  let offsetWeighted = 0;
  for (const e of billRows) {
    const d = dayOf(e.created_at);
    const c = cycleStartOf(d, wallet.salary_day);
    cycles.set(c, (cycles.get(c) ?? 0) + e.amount);
    offsetWeighted += (d - c) * e.amount;
  }
  const billTotal = sum(billRows.map((e) => e.amount));
  const billOffset = billTotal ? Math.round(offsetWeighted / billTotal) : 3;
  const complete = [...cycles.entries()].filter(([c]) => c >= first && c < cycleStartOf(today, wallet.salary_day));
  const billPrior = priorOf.Bills ?? 0;
  let billMonthly = billPrior;
  if (complete.length >= 2) {
    billMonthly = learned * median(complete.map(([, v]) => v)) + (1 - learned) * billPrior;
  } else if (!billPrior) {
    billMonthly = spent.Bills ?? billTotal;
  }

  const hasHistory = names.map((_, c) => hist.some((row) => row[c] > 0));
  // Never-logged commitments stay at the amount the user told us.
  const weight = names.map((_, c) => (hasHistory[c] ? learned : 0));
  const prior = names.map((n) => (priorOf[n] ?? 0) / MONTH);
  const stratumMean = pools.map((pool) =>
    names.map((_, c) => {
      if (c === bi) return 0;
      const h = pool.length ? sum(pool.map((i) => hist[i][c])) / pool.length : 0;
      return weight[c] * h + (1 - weight[c]) * prior[c];
    }),
  );

  const categories = names.map((name, c) => {
    const h = observedDays ? (sum(hist.map((r) => r[c])) / observedDays) * MONTH : 0;
    return {
      name,
      fixed: c === bi,
      monthly: c === bi ? billMonthly : weight[c] * h + (1 - weight[c]) * prior[c] * MONTH,
      spentThisCycle: spent[name] ?? 0,
    };
  });

  const salaryPending =
    wallet.salary > 0 && domOf(today) >= wallet.salary_day && wallet.last_confirmed_month !== isoOf(today).slice(0, 7);

  return {
    today, wallet, categories, observedDays, learned, salaryPending, oneOffs, hist, pools, prior, weight, stratumMean, billOffset,
    nextPayday: nextPaydayAfter(today, wallet.salary_day),
  };
}

// ---------- Goals ----------
/** Earliest deadline first (optimal when one pot funds everything), then priority. */
export function orderGoals<T extends Goal>(goals: T[]): T[] {
  return [...goals].sort((a, b) => {
    if (a.deadline && b.deadline && a.deadline !== b.deadline) return a.deadline < b.deadline ? -1 : 1;
    if (!!a.deadline !== !!b.deadline) return a.deadline ? -1 : 1;
    return a.priority - b.priority || a.id - b.id;
  });
}

// ---------- Simulation ----------
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type GoalForecast = {
  id: number;
  name: string;
  target: number;
  cumulative: number;
  deadline: string | null;
  /** Typical, early (best 10%) and late (worst 10%) day; null = not within the horizon. */
  day: number | null;
  early: number | null;
  late: number | null;
  onTime: number | null; // probability of meeting the deadline
};
export type Forecast = {
  horizon: number;
  freeNow: number;
  p10: number[];
  p50: number[];
  p90: number[];
  goals: GoalForecast[];
  /** Chance the wallet hits zero before the next payday, and the typical day it does. */
  runOut: { probability: number; day: number | null };
};
export type SimOptions = { cuts?: Cuts; oneOff?: number; bands?: boolean };

export function horizonFor(model: Model, goals: Goal[]) {
  const last = Math.max(0, ...goals.map((g) => (g.deadline ? dayFromIso(g.deadline) - model.today + 31 : 0)));
  return Math.min(1095, Math.max(365, last));
}

/**
 * Plays out many possible futures. "Free money" = wallet - savings set aside -
 * what is still expected to be spent before the next payday. Goals are bought in
 * the given order, so a goal is reached when free money passes the running total.
 */
export function simulate(model: Model, goals: Goal[], { cuts = {}, oneOff = 0, bands = true }: SimOptions = {}): Forecast {
  const { wallet, categories, today } = model;
  const H = horizonFor(model, goals);
  const C = categories.length;
  const keep = categories.map((c) => 1 - Math.min(1, Math.max(0, cuts[c.name] ?? 0)));
  const billIdx = categories.findIndex((c) => c.fixed);
  const billMonthly = billIdx >= 0 ? categories[billIdx].monthly * keep[billIdx] : 0;
  const billLeft = billIdx >= 0 ? Math.max(0, billMonthly - categories[billIdx].spentThisCycle) : 0;

  // Calendar, shared by every path.
  const payday = new Uint8Array(H + 1);
  const stratum = new Uint8Array(H + 1);
  const bill = new Float64Array(H + 1);
  const paydaysSoFar = new Uint16Array(H + 1);
  let start = cycleStartOf(today, wallet.salary_day);
  if (H >= 1) bill[Math.min(H, Math.max(1, start + model.billOffset - today))] += billLeft;
  for (let t = 1; t <= H; t++) {
    const d = today + t;
    if (domOf(d) === wallet.salary_day) {
      payday[t] = 1;
      start = d;
      if (t + model.billOffset <= H) bill[t + model.billOffset] += billMonthly;
    }
    paydaysSoFar[t] = paydaysSoFar[t - 1] + payday[t];
    stratum[t] = (isWeekend(d) ? 1 : 0) + (d - start < 5 ? 2 : 0);
  }
  // Expected spend from the end of day t until the next payday. The last, partial
  // cycle is measured as if it continued past the horizon.
  const dayMean = model.stratumMean.map((row) => row.reduce((s, m, c) => s + m * keep[c], 0));
  const reserve = new Float64Array(H + 1);
  const tailDays = nextPaydayAfter(today + H, wallet.salary_day) - (today + H) - 1;
  const lastPayday = payday.lastIndexOf(1);
  const billAfterEnd = lastPayday >= 0 && lastPayday + model.billOffset > H ? billMonthly : 0;
  reserve[H] = tailDays * dayMean[0] + billAfterEnd;
  for (let t = H - 1; t >= 0; t--) reserve[t] = payday[t + 1] ? 0 : reserve[t + 1] + dayMean[stratum[t + 1]] + bill[t + 1];

  const thresholds: number[] = [];
  for (const g of goals) thresholds.push((thresholds.at(-1) ?? 0) + g.target);
  const hits = goals.map(() => new Float64Array(PATHS).fill(Infinity));
  const free = bands ? new Float64Array((H + 1) * PATHS) : null;
  const firstPayday = model.salaryPending ? 1 : model.nextPayday - today;
  const broke: number[] = [];
  const freeNow = wallet.balance - oneOff - wallet.savings - reserve[0];

  // Each category's history/setup mix is drawn separately; the day itself is shared.
  for (let p = 0; p < PATHS; p++) {
    const rand = rng(1009 * (p + 1)); // same futures every run, so comparisons are fair
    let balance = wallet.balance - oneOff;
    let nextGoal = 0;
    let isBroke = balance < 0;
    if (isBroke) broke.push(0);
    for (let t = 0; t <= H; t++) {
      if (t > 0) {
        if (payday[t]) balance += wallet.salary;
        if (t === 1 && model.salaryPending) balance += wallet.salary;
        const pool = model.pools[stratum[t]];
        const pick = rand();
        const row = pool.length ? model.hist[pool[Math.floor(pick * pool.length)]] : null;
        for (let c = 0; c < C; c++) {
          const mix = rand();
          if (c === billIdx) continue;
          balance -= (row && mix < model.weight[c] ? row[c] : model.prior[c]) * keep[c];
        }
        balance -= bill[t] * (0.95 + 0.1 * rand());
        if (!isBroke && t < firstPayday && balance < 0) {
          isBroke = true;
          broke.push(t);
        }
      }
      const f = balance - wallet.savings * (1 + paydaysSoFar[t]) - reserve[t];
      if (free) free[t * PATHS + p] = f;
      while (nextGoal < goals.length && f >= thresholds[nextGoal]) hits[nextGoal++][p] = t;
    }
  }

  const at = (sorted: Float64Array, q: number) => sorted[Math.min(PATHS - 1, Math.floor(q * PATHS))];
  const p10: number[] = [], p50: number[] = [], p90: number[] = [];
  if (free) {
    for (let t = 0; t <= H; t++) {
      const s = free.slice(t * PATHS, (t + 1) * PATHS).sort();
      p10.push(at(s, 0.1));
      p50.push(at(s, 0.5));
      p90.push(at(s, 0.9));
    }
  }
  const toDay = (t: number) => (Number.isFinite(t) ? today + t : null);
  return {
    horizon: H, freeNow, p10, p50, p90,
    goals: goals.map((g, i) => {
      const s = hits[i].slice().sort();
      const due = g.deadline ? dayFromIso(g.deadline) - today : null;
      return {
        id: g.id, name: g.name, target: g.target, cumulative: thresholds[i], deadline: g.deadline,
        day: toDay(at(s, 0.5)), early: toDay(at(s, 0.1)), late: toDay(at(s, 0.9)),
        onTime: due === null ? null : s.filter((t) => t <= due).length / PATHS,
      };
    }),
    runOut: { probability: broke.length / PATHS, day: broke.length ? today + Math.round(median(broke)) : null },
  };
}

// ---------- "Can I afford this?" ----------
export type Affordability = {
  verdict: "yes" | "careful" | "no";
  reason: string;
  freeAfter: number;
  runOutBefore: number;
  runOutAfter: number;
  goals: { id: number; name: string; before: number | null; after: number | null; delayDays: number | null; missesDeadline: boolean }[];
};

export function checkAffordability(model: Model, goals: Goal[], amount: number, cuts: Cuts = {}): Affordability {
  const ordered = orderGoals(goals);
  const before = simulate(model, ordered, { cuts, bands: false });
  const after = simulate(model, ordered, { cuts, oneOff: amount, bands: false });
  const rows = after.goals.map((g, i) => {
    const b = before.goals[i];
    return {
      id: g.id, name: g.name, before: b.day, after: g.day,
      delayDays: b.day !== null && g.day !== null ? g.day - b.day : null,
      missesDeadline: b.onTime !== null && g.onTime !== null && b.onTime >= 0.5 && g.onTime < 0.5,
    };
  });
  const runOutBefore = before.runOut.probability;
  const runOutAfter = after.runOut.probability;
  const missed = rows.find((r) => r.missesDeadline);
  let verdict: Affordability["verdict"] = "yes";
  let reason = "It fits in your free money, with bills and savings still covered.";
  if (amount > model.wallet.balance) {
    verdict = "no";
    reason = "It costs more than you have in your wallet right now.";
  } else if (runOutAfter > 0.2 && runOutAfter > runOutBefore + 0.05) {
    verdict = "no";
    reason = `The chance of running out before payday would be ${Math.round(runOutAfter * 100)}%.`;
  } else if (after.freeNow < 0) {
    verdict = "careful";
    reason = "It would eat into money you need for bills, savings or daily spending before payday.";
  } else if (missed) {
    verdict = "careful";
    reason = `You can pay for it, but "${missed.name}" would probably miss its deadline.`;
  }
  return { verdict, reason, freeAfter: after.freeNow, runOutBefore, runOutAfter, goals: rows };
}

// ---------- Goal Autopilot ----------
export type Plan = {
  /** none: nothing to cut. gentle: no deadlines, so a light trim. */
  mode: "none" | "trim" | "gentle";
  order: Goal[];
  cuts: { category: string; percent: number; from: number; to: number; saves: number }[];
  monthlySurplus: number;
  goals: (GoalForecast & { before: number | null; achievable: boolean })[];
};

/**
 * Finds the least painful set of cuts that meets every deadline with 80% confidence.
 * Pain grows with the square of a cut relative to how flexible the category is; under
 * that cost the cheapest mix trims every category by the same share of its maximum,
 * so the search is over one number. If even the maximum isn't enough, the least
 * important goal in the way moves to the back and is reported as not achievable.
 */
export function planGoals(model: Model, goals: Goal[]): Plan {
  const base = simulate(model, orderGoals(goals), { bands: false });
  const flexible = model.categories.filter((c) => !c.fixed && maxCut(c.name) > 0 && c.monthly >= 300);
  const cutsAt = (level: number): Cuts =>
    Object.fromEntries(flexible.map((c) => [c.name, Math.round(maxCut(c.name) * level * 100) / 100]));

  const late: Goal[] = [];
  let onTrack = orderGoals(goals);
  const order = () => [...onTrack, ...late];
  const failing = (level: number) => {
    const f = simulate(model, order(), { cuts: cutsAt(level), bands: false });
    return onTrack.findIndex((g, i) => g.deadline && f.goals[i].onTime! < CONFIDENCE);
  };

  for (let bad = failing(1); bad >= 0; bad = failing(1)) {
    const drop = onTrack.slice(0, bad + 1).reduce((a, b) =>
      b.priority > a.priority || (b.priority === a.priority && b.target > a.target) ? b : a,
    );
    onTrack = onTrack.filter((g) => g !== drop);
    late.push(drop);
  }

  let level: number;
  let mode: Plan["mode"];
  if (onTrack.some((g) => g.deadline)) {
    let lo = 0, hi = 20; // twentieths of the maximum; hi is known to work
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (failing(mid / 20) < 0) hi = mid;
      else lo = mid + 1;
    }
    level = lo / 20;
    mode = level > 0 ? "trim" : "none";
  } else if (late.length) {
    level = 1; // nothing can be on time; get there as soon as reasonably possible
    mode = "trim";
  } else {
    level = 0.3;
    mode = "gentle";
  }
  if (!flexible.length || !goals.length) {
    level = 0;
    mode = "none";
  }

  const cuts = cutsAt(level);
  const final = simulate(model, order(), { cuts, bands: false });
  const spend = sum(model.categories.map((c) => c.monthly * (1 - (cuts[c.name] ?? 0))));
  return {
    mode,
    order: order(),
    cuts: flexible
      .filter((c) => cuts[c.name] > 0)
      .map((c) => ({
        category: c.name,
        percent: Math.round(cuts[c.name] * 100),
        from: c.monthly,
        to: c.monthly * (1 - cuts[c.name]),
        saves: c.monthly * cuts[c.name],
      }))
      .sort((a, b) => b.saves - a.saves),
    monthlySurplus: model.wallet.salary - model.wallet.savings - spend,
    goals: final.goals.map((g) => ({
      ...g,
      before: base.goals.find((b) => b.id === g.id)!.day,
      achievable: !late.some((l) => l.id === g.id),
    })),
  };
}
