import { GoogleGenAI, type Interactions } from "@google/genai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { COACH_SYSTEM, type CoachTool, coachTools } from "@/lib/finance/coach-tools";
import type { CoachEvent } from "@/lib/finance/coach-types";
import { dayOf, isoOf } from "@/lib/finance/engine";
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

// Best-effort brake so one person can't use up the shared Gemini quota. It is per
// server instance, and Google's own limits apply to the whole project.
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

const NOT_CONNECTED = "The coach isn't connected yet. Whoever runs this app needs to set a working GEMINI_API_KEY on the server.";
// Stronger free models (such as gemini-helium) were often overloaded when this was
// chosen: over 20 seconds per call, or a 503. Set GEMINI_MODEL to try another.
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const MAX_ROUNDS = 8;

/** Lets Gemini call the coach's tools until it has an answer. */
async function answer(
  apiKey: string,
  messages: z.infer<typeof body>["messages"],
  tools: CoachTool[],
  signal: AbortSignal,
): Promise<CoachEvent> {
  const client = new GoogleGenAI({ apiKey });
  const history: Interactions.Step[] = messages.map((m) => ({
    type: m.role === "user" ? "user_input" : "model_output",
    content: [{ type: "text", text: m.content }],
  }));
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const reply = await client.interactions.create(
      {
        model: MODEL,
        store: false, // don't keep a stored copy of someone's finances between calls
        system_instruction: `${COACH_SYSTEM}\n\nToday is ${isoOf(dayOf(Date.now()))}.`,
        generation_config: { thinking_level: "medium", max_output_tokens: 16000 },
        tools: tools.map(({ name, description, parameters }) => ({ type: "function" as const, name, description, parameters })),
        input: history,
      },
      { signal, timeout: 40_000 },
    );
    const steps = reply.steps ?? [];
    const calls = steps.filter((s) => s.type === "function_call");
    if (reply.status === "completed" && !calls.length) {
      const text = reply.output_text?.trim();
      if (text) return { type: "text", text };
      break;
    }
    if (!calls.length || (reply.status !== "requires_action" && reply.status !== "completed")) break;
    // Google needs its own steps back exactly as it sent them.
    history.push(...steps);
    for (const { id, name, arguments: input } of calls) {
      let result: string;
      let is_error = false;
      try {
        const tool = tools.find((t) => t.name === name);
        if (!tool) throw new Error(`Unknown tool: ${name}`);
        result = tool.call(input);
      } catch (err) {
        is_error = true;
        result = err instanceof Error ? err.message : "The tool failed.";
      }
      history.push({ type: "function_result", call_id: id, name, is_error, result: [{ type: "text", text: result }] });
    }
  }
  return { type: "error", text: "The coach couldn't finish that answer. Try a simpler question." };
}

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
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey) return emit({ type: "error", text: NOT_CONNECTED });
        emit(await answer(apiKey, parsed.data.messages, coachTools(data, today, emit), abort.signal));
      } catch (err) {
        if (!abort.signal.aborted) {
          console.error("coach failed:", err);
          const { status, message = "" } = err as { status?: number; message?: string };
          let text = "The coach is unavailable right now. Try again in a minute.";
          // Google answers 400, not 401, when the key itself is wrong.
          if (status === 401 || status === 403 || (status === 400 && /api key/i.test(message))) text = NOT_CONNECTED;
          else if (status === 429) text = "The coach has reached its free usage limit. Try again in a minute, or tomorrow if it keeps happening.";
          else if (status === 503) text = "Google's AI is overloaded right now. Try again in a minute.";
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
