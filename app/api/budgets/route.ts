import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { budgetInput } from "@/lib/finance/validate"

const fail = (error: string, status: number) => NextResponse.json({ error }, { status })
const dbfail = (error: { code?: string; message: string }) =>
  error.code === "PGRST205" || error.code === "42P01"
    ? fail("Spending limits need a database update: run the SQL file in supabase/migrations.", 500)
    : fail(error.message, 500)

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail("not logged in", 401)
  const { data, error } = await supabase.from("budgets").select("category, monthly_limit").eq("user_id", user.id)
  if (error) return dbfail(error)
  return NextResponse.json(data)
}

/** Replaces all limits with the given set. */
export async function PUT(req: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail("not logged in", 401)
  const parsed = budgetInput.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail("invalid limits", 400)
  const updated_at = new Date().toISOString()
  const rows = parsed.data.limits.map((l) => ({ ...l, user_id: user.id, updated_at }))
  const { error } = await supabase.from("budgets").upsert(rows, { onConflict: "user_id,category" })
  if (error) return dbfail(error)
  // Rows not touched by this save belong to the previous plan.
  const { error: staleError } = await supabase.from("budgets").delete().eq("user_id", user.id).lt("updated_at", updated_at)
  if (staleError) return dbfail(staleError)
  return NextResponse.json({ ok: true })
}

export async function DELETE() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail("not logged in", 401)
  const { error } = await supabase.from("budgets").delete().eq("user_id", user.id)
  if (error) return dbfail(error)
  return NextResponse.json({ ok: true })
}
