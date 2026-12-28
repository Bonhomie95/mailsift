import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/admin-auth";
import { clampPage } from "@/lib/paging";
import { getSupabase } from "@/lib/supabase";

export const runtime = "nodejs";

const SIZE = 10;

/**
 * One page of visitor suggestions, newest first. Admin only. Paged here rather
 * than in the browser: anyone can post suggestions, so the list has no limit.
 */
export async function GET(req: NextRequest) {
  if (!(await isAuthed())) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const db = getSupabase();
  if (!db) return NextResponse.json({ rows: [], page: 1, size: SIZE, open: 0, done: 0 });

  const query = new URL(req.url).searchParams;
  const handled = query.get("handled") === "true";
  const wanted = Math.max(1, parseInt(query.get("page") ?? "", 10) || 1);
  // limit(1), not head: true. Node drops the connection after every HEAD request,
  // and reconnecting made this route four times slower.
  const count = (h: boolean) => db.from("suggestions").select("id", { count: "exact" }).eq("handled", h).limit(1);
  const rows = (page: number) =>
    db
      .from("suggestions")
      .select("id, value, note, email, created_at")
      .eq("handled", handled)
      .order("created_at", { ascending: false })
      .order("id") // same-second rows must not swap between pages
      .range((page - 1) * SIZE, page * SIZE - 1);

  const [open, done, first] = await Promise.all([count(false), count(true), rows(wanted)]);
  const failed = open.error || done.error;
  if (failed) return NextResponse.json({ error: failed.message }, { status: 500 });

  // Marking the last row of the last page as done leaves that page empty: step back.
  const page = clampPage(wanted, (handled ? done.count : open.count) ?? 0, SIZE);
  const { data, error } = page === wanted ? first : await rows(page);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ rows: data, page, size: SIZE, open: open.count ?? 0, done: done.count ?? 0 });
}

/** Mark a suggestion as done, or reopen it. Admin only. */
export async function PATCH(req: NextRequest) {
  if (!(await isAuthed())) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const db = getSupabase();
  if (!db) return NextResponse.json({ error: "Supabase not configured." }, { status: 503 });

  const body = await req.json().catch(() => null);
  if (typeof body?.id !== "string" || typeof body.handled !== "boolean")
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const { data, error } = await db
    .from("suggestions")
    .update({ handled: body.handled })
    .eq("id", body.id)
    .select("id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data.length) return NextResponse.json({ error: "That suggestion no longer exists." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
