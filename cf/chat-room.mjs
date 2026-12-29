import { DurableObject } from "cloudflare:workers";

// Live connection for the chat (docs/LIVE-CHAT.md). One room per chat, plus the room
// "agents" for the Support Centre. A room only says "something changed" or "typing":
// browsers then read the chat through /api/chat or /api/support/chat, where access is
// checked. No message text ever comes through here or is stored here.
//
// Sockets hibernate, so an open but quiet chat costs nothing.

export const PROTOCOL = "vintology-chat";
const TOKEN_MS = 60_000; // to open the connection after the app allowed it
const SOCKET_MS = 2 * 3_600_000; // then the browser has to ask again
const TYPING_MS = 1_500;
const MAX_SOCKETS = { customer: 6, agent: 60 };
const MAX_TOKENS = 100;

export class ChatRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); // answered without waking up
  }

  /** Called by the app after it checked who is asking. Single use. */
  async issue(role) {
    if (role !== "customer" && role !== "agent") throw new Error("Unknown role");
    if ((await this.ctx.storage.list({ prefix: "t:", limit: MAX_TOKENS })).size >= MAX_TOKENS) throw new Error("Too many connections at once");
    const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
    await this.ctx.storage.put(`t:${token}`, { role, until: Date.now() + TOKEN_MS });
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + TOKEN_MS + 1_000);
    return token;
  }

  /** Called by the app after a change was saved. */
  async changed(ticketId) {
    this.send(JSON.stringify({ t: "changed", id: ticketId }));
  }

  async fetch(request) {
    const token = tokenOf(request);
    const key = `t:${token}`;
    const known = token ? await this.ctx.storage.get(key) : undefined;
    if (known) await this.ctx.storage.delete(key);
    if (!known || known.until < Date.now()) return new Response("Not allowed", { status: 403 });
    if (this.ctx.getWebSockets(known.role).length >= MAX_SOCKETS[known.role]) return new Response("Too many connections", { status: 429 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [known.role]);
    server.serializeAttachment({ role: known.role, until: Date.now() + SOCKET_MS, typedAt: 0 });
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + SOCKET_MS + 1_000);
    return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": PROTOCOL } });
  }

  async webSocketMessage(ws, message) {
    const me = ws.deserializeAttachment();
    if (!me || me.until < Date.now()) return ws.close(4001, "Expired");
    if (typeof message !== "string" || message.length > 64) return ws.close(1009, "Too large");
    if (message !== "typing" || Date.now() - me.typedAt < TYPING_MS) return;
    ws.serializeAttachment({ ...me, typedAt: Date.now() });
    this.send('{"t":"typing"}', me.role === "agent" ? "customer" : "agent"); // only to the other side
  }

  async webSocketClose(ws, code) {
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { /* already closed */ }
  }

  /** Removes unused codes and expired connections, then sleeps until the next one is due. */
  async alarm() {
    const now = Date.now();
    let next = Infinity;
    for (const [key, { until }] of await this.ctx.storage.list({ prefix: "t:" })) {
      if (until < now) await this.ctx.storage.delete(key);
      else next = Math.min(next, until);
    }
    for (const ws of this.ctx.getWebSockets()) {
      const until = ws.deserializeAttachment()?.until ?? 0;
      if (until < now) ws.close(4001, "Expired");
      else next = Math.min(next, until);
    }
    if (next !== Infinity) await this.ctx.storage.setAlarm(next + 1_000);
  }

  send(text, role) {
    for (const ws of this.ctx.getWebSockets(role)) {
      try { ws.send(text); } catch { /* closing */ }
    }
  }
}

/** Browsers can't set headers on a WebSocket, except the protocol list: "vintology-chat, <token>". */
export function tokenOf(request) {
  const [name, token] = (request.headers.get("sec-websocket-protocol") ?? "").split(",").map((s) => s.trim());
  return name === PROTOCOL && /^[0-9a-f]{48}$/.test(token ?? "") ? token : null;
}

/** /ws/chat?room=…: everything that can be refused without waking a room is refused here. */
export async function connectChat(request, url, env) {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
  let origin = "";
  try { origin = new URL(request.headers.get("origin") ?? "").host; } catch { /* missing or malformed */ }
  if (origin !== url.host) return new Response("Forbidden", { status: 403 });
  const room = url.searchParams.get("room") ?? "";
  if (!env.CHAT || !/^(agents|[a-z0-9]{20,40})$/.test(room) || !tokenOf(request)) return new Response("Not allowed", { status: 403 });
  return env.CHAT.getByName(room).fetch(request);
}
