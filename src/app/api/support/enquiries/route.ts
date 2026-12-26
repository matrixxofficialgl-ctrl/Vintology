import type { NextRequest } from "next/server";
import { clientIp } from "@/server/auth/session";
import { readBodyCapped } from "@/server/body";
import { AppError } from "@/server/errors";
import { authenticateEnquirySource, deleteEnquiry, receiveEnquiry } from "@/server/services/enquiries";
import type { EnquirySource } from "@/domain/support";

/** Server-to-server only: our other websites send their enquiries here (docs/ENQUIRIES.md). Cookies are never read. */
async function handle(req: NextRequest, run: (source: EnquirySource, raw: string) => Promise<Response>) {
  const answer = (body: object, status: number) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
  try {
    const source = await authenticateEnquirySource(req.headers.get("authorization"), await clientIp());
    const raw = await readBodyCapped(req, 64 * 1024);
    if (raw === null) return answer({ error: "Request too large." }, 413);
    const res = await run(source, raw);
    res.headers.set("cache-control", "no-store");
    return res;
  } catch (e) {
    if (e instanceof AppError) return answer({ error: e.message }, e.status);
    console.error("[enquiries] request failed", e instanceof Error ? e.name : "unknown"); // no customer details in logs
    return answer({ error: "Something went wrong. Try again later." }, 500);
  }
}

export const POST = (req: NextRequest) =>
  handle(req, async (source, raw) => {
    const r = await receiveEnquiry(source, raw);
    return Response.json(r, { status: r.created ? 201 : 200 });
  });

export const DELETE = (req: NextRequest) => handle(req, async (source, raw) => Response.json(await deleteEnquiry(source, raw)));
