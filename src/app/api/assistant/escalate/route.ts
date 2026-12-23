import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { getActor } from "@/server/auth/session";
import { rateLimit } from "@/server/rate-limit";
import { AppError } from "@/server/errors";
import { escalateToHuman } from "@/server/services/assistant";
import { readBodyCapped } from "@/server/body";

/** "Talk to a person": opens a support ticket; the chat is attached only with consent. */
export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  let originHost = "";
  try { originHost = origin ? new URL(origin).host : ""; } catch { /* malformed */ }
  if (!origin || originHost !== req.headers.get("host")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Please sign in to contact our team, or use the contact page." }, { status: 401 });
  try {
    await rateLimit("report", `escalate:${actor.userId}`);
    const raw = await readBodyCapped(req, 32_000);
    if (raw === null) return NextResponse.json({ error: "Message too long." }, { status: 413 });
    const r = await escalateToHuman(actor, (() => { try { return JSON.parse(raw); } catch { return null; } })());
    return NextResponse.json({ ok: true, ticketId: r.ticketId });
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: "Choose a topic and describe the issue in at least 10 characters." }, { status: 422 });
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("[assistant] escalation failed", e);
    return NextResponse.json({ error: "Something went wrong. Please try the contact page." }, { status: 500 });
  }
}
