"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, LoaderCircle, Send } from "lucide-react";
import { cutsToLimits } from "@/components/future/autopilot";
import { NoData, SampleBanner, card, field, inr, primaryButton } from "@/components/future/shared";
import type { CoachEvent, CoachMessage, GoalOffer } from "@/lib/finance/coach-types";
import { type Plan, dayFromIso, formatDay } from "@/lib/finance/engine";
import { send, useFinance } from "@/lib/finance/use-finance";

type Offer = { kind: "goal"; goal: GoalOffer } | { kind: "limits"; cuts: Plan["cuts"] };
type Turn = CoachMessage & { offers?: Offer[]; failed?: boolean };

const STARTERS = [
  "How am I doing this month?",
  "Plan a ₹40,000 Goa trip in 4 months",
  "Can I afford ₹8,000 shoes?",
  "Where could I save without noticing?",
];

export default function CoachPage() {
  const { status, isSample, toggleSample, reload } = useFinance();
  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {isSample && <SampleBanner onExit={toggleSample} />}
      {status === "ready" ? (
        <Chat key={isSample ? "sample" : "real"} isSample={isSample} onSaved={reload} />
      ) : (
        <NoData status={status} onSample={toggleSample} />
      )}
    </main>
  );
}

function Chat({ isSample, onSaved }: { isSample: boolean; onSaved: () => Promise<void> }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [progress, setProgress] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (turns.length) end.current?.scrollIntoView({ block: "nearest" });
  }, [turns, progress]);

  const ask = async (question: string) => {
    const content = question.trim();
    if (!content || progress) return;
    // Failed answers were never part of the conversation, nor were their questions.
    const kept = turns.filter((t, i) => !t.failed && !turns[i + 1]?.failed);
    const shown: Turn[] = [...turns, { role: "user", content }];
    setTurns(shown);
    setInput("");
    setProgress("Thinking");
    const offers: Offer[] = [];
    let answer: Turn = { role: "assistant", content: "The coach stopped before answering. Try again.", failed: true };
    const controller = new AbortController();
    abort.current = controller;
    const handle = (event: CoachEvent) => {
      if (event.type === "status") setProgress(event.text);
      else if (event.type === "goal") offers.push({ kind: "goal", goal: event.goal });
      else if (event.type === "limits") offers.push({ kind: "limits", cuts: event.cuts });
      else answer = { role: "assistant", content: event.text, failed: event.type === "error" };
    };
    try {
      // An odd number keeps the first message a user one.
      const messages = [...kept, { role: "user" as const, content }].slice(-19).map(({ role, content }) => ({ role, content }));
      const res = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sample: isSample, messages }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        handle({ type: "error", text: (await res.json().catch(() => null))?.error ?? "The coach is unavailable right now." });
      } else {
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const lines = (buffer + value).split("\n");
          buffer = lines.pop()!;
          for (const line of lines) if (line) handle(JSON.parse(line));
        }
      }
    } catch {
      if (controller.signal.aborted) return;
      handle({ type: "error", text: "Could not reach the coach. Check your connection and try again." });
    }
    setTurns([...shown, answer.failed ? answer : { ...answer, offers }]);
    setProgress(null);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    ask(input);
  };

  return (
    <section className={`${card} flex flex-col min-h-[70vh]`}>
      <h1 className="text-xl font-bold tracking-tight">Money coach</h1>
      <p className="text-sm text-muted-foreground mt-1">
        Ask about your spending or plan something new. Your wallet, goals and spending summary are sent to Gemini, an AI by Google, to answer. On its free plan, Google may use them to improve its products.
      </p>
      <div className="flex-1 py-6 space-y-5" aria-live="polite">
        {turns.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {STARTERS.map((s) => (
              <button key={s} type="button" onClick={() => ask(s)} className="px-4 py-2.5 rounded-xl border border-input bg-background hover:bg-muted text-sm text-left cursor-pointer">
                {s}
              </button>
            ))}
          </div>
        )}
        {turns.map((t, i) =>
          t.role === "user" ? (
            <p key={i} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-primary text-primary-foreground px-4 py-2.5 text-sm whitespace-pre-wrap break-words">{t.content}</p>
          ) : (
            <div key={i} className="space-y-3 max-w-[95%]">
              <p className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${t.failed ? "text-destructive" : ""}`}>{t.content}</p>
              {t.offers?.map((o, j) => <OfferCard key={j} offer={o} isSample={isSample} onSaved={onSaved} />)}
            </div>
          ),
        )}
        {progress && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="w-4 h-4 animate-spin motion-reduce:animate-none" />
            {progress}...
          </p>
        )}
        <div ref={end} />
      </div>
      <form onSubmit={submit} className="flex gap-3">
        <input value={input} onChange={(e) => setInput(e.target.value)} maxLength={2000} placeholder="Ask your coach" aria-label="Message to the coach" className={field} />
        <button type="submit" disabled={!!progress || !input.trim()} className={primaryButton} aria-label="Send">
          <Send className="w-4 h-4" />
        </button>
      </form>
    </section>
  );
}

function OfferCard({ offer, isSample, onSaved }: { offer: Offer; isSample: boolean; onSaved: () => Promise<void> }) {
  const [state, setState] = useState<"idle" | "busy" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const accept = async () => {
    setState("busy");
    const problem = offer.kind === "goal"
      ? await send("/api/goals", "POST", offer.goal)
      : await send("/api/budgets", "PUT", { limits: cutsToLimits(offer.cuts) });
    setError(problem);
    setState(problem ? "idle" : "saved");
    if (!problem) await onSaved();
  };
  return (
    <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-3 text-sm">
      {offer.kind === "goal" ? (
        <div>
          <p className="font-bold">New goal: {offer.goal.name}</p>
          <p className="text-muted-foreground">
            {inr(offer.goal.target)}{offer.goal.deadline && `, by ${formatDay(dayFromIso(offer.goal.deadline))}`}
          </p>
        </div>
      ) : (
        <div>
          <p className="font-bold">Monthly spending limits</p>
          <ul className="mt-1 text-muted-foreground tabular-nums">
            {offer.cuts.map((c) => <li key={c.category}>{c.category}: {inr(c.to)} (now {inr(c.from)})</li>)}
          </ul>
        </div>
      )}
      {error && <p className="text-destructive" role="alert">{error}</p>}
      <button type="button" disabled={state !== "idle" || isSample} onClick={accept} className={primaryButton}>
        {state === "saved" && <Check className="w-4 h-4" />}
        {isSample ? "Saving is off for sample data" : state === "saved" ? "Saved" : offer.kind === "goal" ? "Save goal" : "Use these limits"}
      </button>
    </div>
  );
}
