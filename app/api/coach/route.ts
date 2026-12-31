import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { COACH_SYSTEM, coachTools } from "@/lib/finance/coach-tools";
import type { CoachEvent } from "@/lib/finance/coach-types";
import { dayOf } from "@/lib/finance/engine";
import { toExpense, toGoal, toWallet } from "@/lib/finance/rows";
import { sampleData } from "@/lib/finance/sample";

export const maxDuration = 120;

const body = z.object({
  sample: z.boolean().optional(),
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(4000) }))
    .min(1)
    .max(30)
    .refine((m) => m[0].role === "user" && m.at(-1)!.role === "user"),
});

// Best-effort brake on API spend. It is per server instance, so set a spend limit
// in the Claude Console too before opening this to the public.
const HOURLY_LIMIT = 30;
const recent = new Map<string, number[]>();
function overLimit(userId: string) {
  const now = Date.now();
  const times = (recent.get(userId) ?? []).filter((t) => now - t < 3_600_000);
  if (times.length < HOURLY_LIMIT) times.push(now);
  else return true;
  recent.set(userId, times);
  return false;
}

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail("Log in to talk to the coach.", 401);
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("That message could not be sent.", 400);
  if (overLimit(user.id)) return fail("You have reached the hourly limit for the coach. Try again later.", 429);

  const today = dayOf(Date.now());
  let data: ReturnType<typeof sampleData>;
  if (parsed.data.sample) {
    data = sampleData(today);
  } else {
    const [w, g, e] = await Promise.all([
      supabase.from("wallet").select("*").eq("user_id", user.id).maybeSingle(),
      supabase.from("goals").select("*"),
      supabase.from("expenditure").select("*").order("created_at", { ascending: false }),
    ]);
    const error = w.error ?? g.error ?? e.error;
    if (error) return fail(error.message, 500);
    if (!w.data) return fail("Set up your wallet first.", 400);
    data = { wallet: toWallet(w.data), goals: g.data!.map(toGoal), expenses: e.data!.map(toExpense) };
  }

  const encoder = new TextEncoder();
  const abort = new AbortController();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: CoachEvent) => {
        if (!abort.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      try {
        const client = new Anthropic();
        const final = await client.beta.messages.toolRunner(
          {
            model: "claude-opus-5-6",
            max_tokens: 16000,
            max_iterations: 8,
            output_config: { effort: "medium" },
            system: COACH_SYSTEM,
            cache_control: { type: "ephemeral" },
            tools: coachTools(data, today, emit),
            messages: parsed.data.messages,
            // If a safety check declines by mistake, another model answers instead.
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            thread: false, // don't keep a stored copy of someone's finances between calls
          },
          { signal: abort.signal },
        );
        const text = final.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
        if (final.stop_reason === "end_turn" && text) emit({ type: "text", text });
        else if (final.stop_reason === "refusal") emit({ type: "error", text: "The coach can't help with that one. Try asking about your spending or goals." });
        else emit({ type: "error", text: "The coach couldn't finish that answer. Try a simpler question." });
      } catch (err) {
        if (!abort.signal.aborted) {
          console.error("coach failed:", err);
          let text = "The coach is unavailable right now. Try again in a minute.";
          if (err instanceof Anthropic.AuthenticationError || !(err instanceof Anthropic.APIError)) {
            text = "The coach isn't connected yet. Whoever runs this app needs to set up a Claude API key on the server.";
          } else if (err instanceof Anthropic.RateLimitError) {
            text = "The coach is busy. Try again in a minute.";
          }
          emit({ type: "error", text });
        }
      } finally {
        if (!abort.signal.aborted) controller.close();
      }
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
