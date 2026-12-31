"use client";

import { useCallback, useEffect, useState } from "react";
import { type Expense, type Goal, type Wallet, dayOf } from "./engine";
import { toExpense, toGoal, toWallet } from "./rows";
import { sampleData } from "./sample";

export type Limit = { category: string; monthly_limit: number };
export type FinanceData = { wallet: Wallet; goals: Goal[]; expenses: Expense[]; limits: Limit[] };
type Result =
  | { status: "loading" | "signin" | "setup" | "error"; data: null }
  | { status: "ready"; data: FinanceData };

async function fetchAll(): Promise<Result> {
  try {
    const [w, g, e, b] = await Promise.all(
      ["/api/wallet", "/api/goals", "/api/expenditure", "/api/budgets"].map((u) => fetch(u)),
    );
    if (w.status === 401) return { status: "signin", data: null };
    if (!w.ok || !g.ok || !e.ok) return { status: "error", data: null };
    const wallet = await w.json();
    if (!wallet) return { status: "setup", data: null };
    return {
      status: "ready",
      data: {
        wallet: toWallet(wallet),
        goals: (await g.json()).map(toGoal),
        expenses: (await e.json()).map(toExpense),
        // Limits are optional: everything else works before the migration is run.
        limits: b.ok
          ? (await b.json()).map((l: Limit) => ({ category: l.category, monthly_limit: Number(l.monthly_limit) }))
          : [],
      },
    };
  } catch {
    return { status: "error", data: null };
  }
}

/** The signed-in user's finances, or made-up sample data when `sample` is on. */
export function useFinance() {
  // Set together with the data, because the clock can't be read while prerendering.
  const [today, setToday] = useState(0);
  const [real, setReal] = useState<Result>({ status: "loading", data: null });
  const [sample, setSample] = useState<FinanceData | null>(null);

  const reload = useCallback(async () => setReal(await fetchAll()), []);
  useEffect(() => {
    let live = true;
    fetchAll().then((r) => {
      if (!live) return;
      setToday(dayOf(Date.now()));
      setReal(r);
    });
    return () => {
      live = false;
    };
  }, []);

  const toggleSample = () => {
    const now = dayOf(Date.now());
    setToday(now);
    setSample(sample ? null : { ...sampleData(now), limits: [] });
  };
  const current: Result = sample ? { status: "ready", data: sample } : real;
  return { today, ...current, isSample: !!sample, toggleSample, reload };
}

export async function send(url: string, method: string, body?: unknown): Promise<string | null> {
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.ok) return null;
    return (await res.json().catch(() => null))?.error ?? "Something went wrong. Try again.";
  } catch {
    return "Could not reach the server. Check your connection and try again.";
  }
}
