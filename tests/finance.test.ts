import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Expense, type Goal, type Wallet, buildModel, checkAffordability, dayFromIso, dayOf, heldBack, isoOf, orderGoals, planGoals, simulate,
} from "../lib/finance/engine";
import { findInsights } from "../lib/finance/insights";
import { sampleData } from "../lib/finance/sample";

const today = dayFromIso("2026-12-12");
const wallet: Wallet = {
  balance: 50000, salary: 60000, salary_day: 1, bills: 15000, groceries: 9000, petrol: 3000, savings: 5000, other: 1000,
  last_confirmed_month: "2026-12",
};
const goal = (over: Partial<Goal>): Goal => ({ id: 1, name: "g", target: 20000, deadline: null, priority: 2, ...over });
const spend = (iso: string, category: string, amount: number, item = "x"): Expense => ({
  category, amount, item, created_at: `${iso}T12:00:00+05:30`,
});

test("days follow India time", () => {
  assert.equal(isoOf(dayOf("2026-12-11T19:00:00Z")), "2026-12-12");
  assert.equal(isoOf(dayOf("2026-12-11T18:00:00Z")), "2026-12-11");
});

test("commitments already paid this cycle are not held back twice", () => {
  assert.equal(heldBack(wallet, [], today), 33000);
  assert.equal(heldBack(wallet, [spend("2026-12-03", "Bills", 15000), spend("2026-12-05", "Food", 4000)], today), 14000);
  assert.equal(heldBack(wallet, [spend("2026-11-20", "Bills", 15000)], today), 33000, "last cycle does not count");
  assert.equal(heldBack(wallet, [spend("2026-12-05", "Food", 12000)], today), 24000, "overspending never goes negative");
});

test("with no history the forecast is exactly the setup numbers", () => {
  const m = buildModel(wallet, [], today);
  const f = simulate(m, []);
  // Yearly surplus: 12 paydays of salary less all commitments and savings.
  const monthly = 60000 - 15000 - 9000 - 3000 - 5000 - 1000;
  assert.ok(Math.abs(f.p50[365] - f.freeNow - 12 * monthly) < 0.03 * 12 * monthly, `${f.p50[365] - f.freeNow}`);
});

test("free money does not drift between paydays on average", () => {
  const s = sampleData(today);
  const f = simulate(buildModel(s.wallet, s.expenses, today), []);
  assert.ok(Math.abs(f.p50[18] - f.freeNow) < 1500, `${f.freeNow} -> ${f.p50[18]}`);
});

test("spending less never makes a goal later; spending more never makes it earlier", () => {
  const s = sampleData(today);
  const m = buildModel(s.wallet, s.expenses, today);
  const goals = orderGoals(s.goals);
  const base = simulate(m, goals);
  const less = simulate(m, goals, { cuts: { Food: 0.3, Shopping: 0.5 } });
  const more = simulate(m, goals, { oneOff: 15000 });
  base.goals.forEach((g, i) => {
    assert.ok(less.goals[i].day! <= g.day!);
    assert.ok(more.goals[i].day! >= g.day!);
  });
  assert.deepEqual(simulate(m, goals), base, "same inputs, same answer");
});

test("a never-logged commitment is not forgotten", () => {
  const expenses = Array.from({ length: 90 }, (_, i) => spend(isoOf(today - i), "Food", 300));
  const m = buildModel(wallet, expenses, today);
  assert.equal(m.categories.find((c) => c.name === "Bills")!.monthly, 15000);
});

test("a one-off purchase is not forecast to repeat", () => {
  const usual = Array.from({ length: 90 }, (_, i) => spend(isoOf(today - i), "Shopping", 200));
  const phone = spend("2026-12-01", "Shopping", 55000, "Phone");
  const a = buildModel(wallet, usual, today);
  const b = buildModel(wallet, [...usual, phone], today);
  assert.deepEqual(b.oneOffs, [phone]);
  assert.ok(Math.abs(a.categories.find((c) => c.name === "Shopping")!.monthly - b.categories.find((c) => c.name === "Shopping")!.monthly) < 1);
});

test("the plan meets a tight deadline with the smallest trim", () => {
  const s = sampleData(today);
  const m = buildModel(s.wallet, s.expenses, today);
  const plan = planGoals(m, s.goals);
  assert.equal(plan.mode, "trim");
  for (const g of plan.goals.filter((g) => g.deadline)) assert.ok(g.achievable && g.onTime! >= 0.8, `${g.name} ${g.onTime}`);
  assert.ok(plan.cuts.length > 0 && !plan.cuts.some((c) => c.category === "Bills"));
});

test("an impossible goal is reported and does not sink the possible one", () => {
  const m = buildModel(wallet, [], today);
  const plan = planGoals(m, [
    goal({ id: 1, name: "car", target: 900000, deadline: "2027-02-01", priority: 3 }),
    goal({ id: 2, name: "trip", target: 30000, deadline: "2027-03-15", priority: 1 }),
  ]);
  const by = Object.fromEntries(plan.goals.map((g) => [g.name, g]));
  assert.equal(by.car.achievable, false);
  assert.equal(by.trip.achievable, true);
  assert.ok(by.trip.onTime! >= 0.8);
  assert.equal(plan.goals[0].name, "trip");
});

test("affordability verdicts", () => {
  const m = buildModel(wallet, [], today);
  assert.equal(checkAffordability(m, [], 1000).verdict, "yes");
  assert.equal(checkAffordability(m, [], 60000).verdict, "no");
  assert.equal(checkAffordability(m, [], 49000).verdict, "no", "would run out before payday");
  assert.equal(checkAffordability(m, [], 25000).verdict, "careful", "eats into held-back money");
});

test("unconfirmed salary arrives once", () => {
  const paid = simulate(buildModel(wallet, [], today), []);
  const pending = simulate(buildModel({ ...wallet, last_confirmed_month: "2026-11" }, [], today), []);
  assert.ok(Math.abs(pending.p50[10] - paid.p50[10] - 60000) < 1);
  assert.equal(pending.freeNow, paid.freeNow);
});

test("edge cases: nothing set up, payday 28, far deadline", () => {
  const zero: Wallet = { balance: 0, salary: 0, salary_day: 28, bills: 0, groceries: 0, petrol: 0, savings: 0, other: 0, last_confirmed_month: null };
  const m = buildModel(zero, [], today);
  const f = simulate(m, [goal({ deadline: "2032-01-01" })]);
  assert.equal(f.horizon, 1095);
  assert.equal(f.goals[0].day, null);
  assert.equal(f.runOut.probability, 0);
  assert.equal(planGoals(m, []).mode, "none");
  assert.equal(planGoals(m, [goal({ deadline: "2027-01-01" })]).goals[0].achievable, false);
});

test("insights find the planted patterns and stay quiet without data", () => {
  const s = sampleData(today);
  const m = buildModel(s.wallet, s.expenses, today);
  const ids = findInsights(m, s.expenses, simulate(m, [])).map((i) => i.id);
  for (const id of ["payday", "unusual", "repeating"]) assert.ok(ids.includes(id), id);
  assert.deepEqual(findInsights(buildModel(wallet, [], today), [], simulate(buildModel(wallet, [], today), [])), []);
});
