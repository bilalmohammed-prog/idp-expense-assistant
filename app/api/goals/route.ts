import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { goalInput, goalPatch } from "@/lib/finance/validate"

const fail = (error: string, status: number) => NextResponse.json({ error }, { status })
// PostgREST / Postgres codes for "that column does not exist"
const dbfail = (error: { code?: string; message: string }) =>
  error.code === "PGRST204" || error.code === "42703"
    ? fail("Goal deadlines need a database update: run the SQL file in supabase/migrations.", 500)
    : fail(error.message, 500)

async function session() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return { supabase, user }
}

export async function GET() {
  const { supabase, user } = await session()
  if (!user) return fail("not logged in", 401)
  const { data, error } = await supabase.from("goals").select("*").order("created_at", { ascending: true })
  if (error) return dbfail(error)
  return NextResponse.json(data)
}

export async function POST(req: Request) {
  const { supabase, user } = await session()
  if (!user) return fail("not logged in", 401)
  const parsed = goalInput.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail("invalid goal", 400)
  const { name, target, deadline, priority } = parsed.data
  // Only send the new columns when used, so plain goals work before the migration.
  const row = { name, target, ...(deadline && { deadline }), ...(priority && priority !== 2 && { priority }) }
  const { data, error } = await supabase.from("goals").insert(row).select().single()
  if (error) return dbfail(error)
  return NextResponse.json(data, { status: 201 })
}

export async function PATCH(req: Request) {
  const { supabase, user } = await session()
  if (!user) return fail("not logged in", 401)
  const parsed = goalPatch.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail("invalid goal", 400)
  const { id, ...changes } = parsed.data
  if (!Object.keys(changes).length) return fail("nothing to change", 400)
  const { data, error } = await supabase.from("goals").update(changes).eq("id", id).select().maybeSingle()
  if (error) return dbfail(error)
  if (!data) return fail("goal not found", 404)
  return NextResponse.json(data)
}

export async function DELETE(req: Request) {
  const { supabase, user } = await session()
  if (!user) return fail("not logged in", 401)
  const id = new URL(req.url).searchParams.get("id")
  if (!id) return fail("missing id", 400)
  const { error } = await supabase.from("goals").delete().eq("id", id)
  if (error) return dbfail(error)
  return NextResponse.json({ ok: true })
}
