import type { Expense, Goal, Wallet } from "./engine";

// Database rows arrive with numerics as strings and possibly missing columns.
type Row = Record<string, unknown>;
const num = (v: unknown) => Number(v) || 0;

export const toWallet = (r: Row): Wallet => ({
  balance: num(r.balance),
  salary: num(r.salary),
  salary_day: Math.min(28, Math.max(1, Math.floor(num(r.salary_day)) || 1)),
  bills: num(r.bills),
  groceries: num(r.groceries),
  petrol: num(r.petrol),
  savings: num(r.savings),
  other: num(r.other),
  last_confirmed_month: r.last_confirmed_month ? String(r.last_confirmed_month) : null,
});
export const toGoal = (r: Row): Goal => ({
  id: num(r.id),
  name: String(r.name),
  target: num(r.target),
  deadline: r.deadline ? String(r.deadline).slice(0, 10) : null,
  priority: num(r.priority) || 2,
});
export const toExpense = (r: Row): Expense => ({
  category: String(r.category),
  item: String(r.item),
  amount: num(r.amount),
  created_at: String(r.created_at),
});
