import type { Plan } from "./engine";

export type CoachMessage = { role: "user" | "assistant"; content: string };
export type GoalOffer = { name: string; target: number; deadline: string | null; priority: number };
/** One JSON object per line on the /api/coach response stream. */
export type CoachEvent =
  | { type: "status"; text: string }
  | { type: "text"; text: string }
  | { type: "goal"; goal: GoalOffer }
  | { type: "limits"; cuts: Plan["cuts"] }
  | { type: "error"; text: string };
