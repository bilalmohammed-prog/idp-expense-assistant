import { type Expense, type Goal, type Wallet, cycleStartOf, isWeekend, isoOf } from "./engine";

/** A made-up person with six months of history. Never written to the database. */
export function sampleData(today: number): { wallet: Wallet; goals: Goal[]; expenses: Expense[] } {
  let seed = 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const salaryDay = 1;
  const expenses: Expense[] = [];
  const add = (day: number, category: string, item: string, amount: number) =>
    expenses.push({ category, item, amount: Math.round(amount), created_at: `${isoOf(day)}T12:00:00+05:30` });
  const pick = (xs: string[]) => xs[Math.floor(rand() * xs.length)];

  for (let d = today - 179; d <= today; d++) {
    const sincePay = d - cycleStartOf(d, salaryDay);
    const boost = (sincePay < 5 ? 1.8 : 1) * (isWeekend(d) ? 1.5 : 1);
    if (sincePay === 2) add(d, "Bills", "Rent", 16000);
    if (sincePay === 4) add(d, "Bills", "Electricity", 1700 + rand() * 500);
    if (sincePay === 7) add(d, "Bills", "Fibre internet", 899);
    if (sincePay === 9) add(d, "Entertainment", "Video streaming", 649);
    if (rand() < 0.75) add(d, "Food", pick(["Lunch", "Groceries", "Coffee and snacks", "Food delivery"]), (150 + rand() * 350) * boost);
    if (rand() < 0.35) add(d, "Travel", pick(["Petrol", "Cab ride", "Metro top-up"]), 120 + rand() * 480);
    if (rand() < 0.14 * boost) add(d, "Shopping", pick(["Clothes", "Home stuff", "Online order"]), 600 + rand() * 1900);
    if (rand() < 0.12 * boost) add(d, "Entertainment", pick(["Movie", "Night out", "Games"]), 350 + rand() * 1100);
    if (rand() < 0.1) add(d, "Others", pick(["Medicine", "Haircut", "Gift"]), 200 + rand() * 700);
  }
  add(today - 6, "Shopping", "Festival outfit", 7200);

  return {
    wallet: {
      balance: 32000, salary: 65000, salary_day: salaryDay, bills: 19000, groceries: 11000, petrol: 4000,
      savings: 6000, other: 1500, last_confirmed_month: isoOf(today).slice(0, 7),
    },
    goals: [
      { id: -1, name: "Goa trip", target: 40000, deadline: isoOf(today + 95), priority: 1 },
      { id: -2, name: "Laptop", target: 75000, deadline: isoOf(today + 160), priority: 2 },
      { id: -3, name: "Headphones", target: 12000, deadline: null, priority: 3 },
    ],
    expenses,
  };
}
