import type { NextRequest } from "next/server";
import { clientIp } from "@/server/auth/session";
import { readBodyCapped } from "@/server/body";
import { AppError } from "@/server/errors";
import { handleMcp, rpcError } from "@/server/mcp";
import { authenticateConnector } from "@/server/services/connector";

/**
 * Admin connector endpoint for MCP clients such as Muse. Keys are created in
 * Admin → Connectors; without one every request is refused. Cookies are never
 * read here, so a signed-in administrator's browser can't be used against it.
 */
export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin !== null) {
    let host = "";
    try { host = new URL(origin).host; } catch { /* malformed */ }
    if (host !== req.headers.get("host")) return rpcError(null, -32600, "Origin not allowed", 403);
  }
  try {
    const session = await authenticateConnector(req.headers.get("authorization"), await clientIp());
    const raw = await readBodyCapped(req, 64 * 1024);
    if (raw === null) return rpcError(null, -32600, "Request too large", 413);
    return await handleMcp(session, raw, req.headers);
  } catch (e) {
    if (e instanceof AppError) {
      const res = rpcError(null, -32600, e.message, e.status);
      if (e.status === 401) res.headers.set("www-authenticate", 'Bearer realm="vintology-admin"');
      return res;
    }
    console.error("[connector] request failed", e);
    return rpcError(null, -32603, "Internal error", 500);
  }
}
