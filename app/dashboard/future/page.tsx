"use client";

import { useMemo } from "react";
import { Afford } from "@/components/future/afford";
import { Autopilot } from "@/components/future/autopilot";
import { Radar } from "@/components/future/radar";
import { NoData, SampleBanner } from "@/components/future/shared";
import { TimeMachine } from "@/components/future/time-machine";
import { buildModel } from "@/lib/finance/engine";
import { type FinanceData, useFinance } from "@/lib/finance/use-finance";

export default function FuturePage() {
  const { today, status, data, isSample, toggleSample, reload } = useFinance();
  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <h1 className="sr-only">Your future</h1>
      {isSample && <SampleBanner onExit={toggleSample} />}
      {status === "ready" ? (
        <Content key={isSample ? "sample" : "real"} today={today} data={data} isSample={isSample} reload={reload} />
      ) : (
        <NoData status={status} onSample={toggleSample} />
      )}
    </main>
  );
}

function Content({ today, data, isSample, reload }: {
  today: number;
  data: FinanceData;
  isSample: boolean;
  reload: () => Promise<void>;
}) {
  const { wallet, goals, expenses, limits } = data;
  const model = useMemo(() => buildModel(wallet, expenses, today), [wallet, expenses, today]);
  return (
    <>
      <TimeMachine model={model} goals={goals} />
      <div className="grid lg:grid-cols-2 gap-6 items-start">
        <Afford model={model} goals={goals} />
        <Autopilot model={model} goals={goals} limits={limits} isSample={isSample} onSaved={reload} />
      </div>
      <Radar model={model} expenses={expenses} />
    </>
  );
}
