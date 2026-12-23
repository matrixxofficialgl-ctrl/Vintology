import { NextResponse, type NextRequest } from "next/server";
import { getActor } from "@/server/auth/session";
import { sniff, storage } from "@/server/storage";
import { rateLimit } from "@/server/rate-limit";
import { AppError } from "@/server/errors";

const MAX_IMAGE = 5 * 1024 * 1024;
const MAX_DOC = 8 * 1024 * 1024;

/**
 * Authenticated upload endpoint.
 *  - same-origin check (CSRF defence for this cookie-authenticated route)
 *  - size limits, magic-byte type detection, random server-side filenames
 *  - verification documents go to private storage and never get a public URL
 */
export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  let originHost = "";
  try { originHost = origin ? new URL(origin).host : ""; } catch { /* malformed */ }
  if (!origin || originHost !== req.headers.get("host")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  try {
    await rateLimit("message", `upload:${actor.userId}`);
  } catch (e) {
    return NextResponse.json({ error: (e as AppError).message }, { status: 429 });
  }

  if (Number(req.headers.get("content-length") ?? 0) > MAX_DOC + 64 * 1024) {
    return NextResponse.json({ error: "File is too large (max 8 MB)." }, { status: 413 });
  }
  const form = await req.formData();
  const file = form.get("file");
  const purpose = form.get("purpose") === "verification" ? "verification" : "media";
  if (!(file instanceof File)) return NextResponse.json({ error: "No file received." }, { status: 400 });
  const limit = purpose === "verification" ? MAX_DOC : MAX_IMAGE;
  if (file.size > limit) return NextResponse.json({ error: `File is too large (max ${limit / 1024 / 1024} MB).` }, { status: 413 });

  const bytes = Buffer.from(await file.arrayBuffer());
  const type = sniff(bytes);
  if (!type || (purpose === "media" && type.ext === "pdf")) {
    return NextResponse.json({ error: purpose === "media" ? "Upload a JPG, PNG, WebP or GIF image." : "Upload an image or PDF." }, { status: 415 });
  }
  if (purpose === "verification" && actor.vendorIds.length === 0) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  // Private keys embed the uploader id; verification submission only accepts
  // keys under the submitter's own prefix, so nobody can attach (or probe)
  // another seller's documents.
  try {
    const saved = await storage.put(purpose === "verification" ? "private" : "public", bytes, type.ext, purpose === "verification" ? actor.userId : undefined);
    return NextResponse.json({ url: saved.url, key: saved.key });
  } catch (e) {
    // Includes the fail-closed private-bucket check: never fall back to public storage.
    console.error("[uploads] storage failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Uploads are temporarily unavailable. Please try again later." }, { status: 503 });
  }
}
