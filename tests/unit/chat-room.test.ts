import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({ DurableObject: class { constructor(public ctx: unknown, public env: unknown) {} } }));

/** The room itself, with a stand-in for the Workers runtime. The real one is exercised by the local Worker check. */
class Socket {
  sent: string[] = [];
  closed: number | null = null;
  data: unknown = null;
  send(t: string) { this.sent.push(t); }
  close(code: number) { this.closed = code; }
  serializeAttachment(d: unknown) { this.data = d; }
  deserializeAttachment() { return this.data; }
}
const sockets: { ws: Socket; tag: string }[] = [];
const stored = new Map<string, unknown>();
let alarm: number | null = null;
const ctx = {
  setWebSocketAutoResponse() {},
  acceptWebSocket: (ws: Socket, [tag]: string[]) => sockets.push({ ws, tag: tag! }),
  getWebSockets: (tag?: string) => sockets.filter((s) => s.ws.closed === null && (!tag || s.tag === tag)).map((s) => s.ws),
  storage: {
    get: async (k: string) => stored.get(k), put: async (k: string, v: unknown) => void stored.set(k, v), delete: async (k: string) => stored.delete(k),
    list: async ({ prefix }: { prefix: string }) => new Map([...stored].filter(([k]) => k.startsWith(prefix))),
    getAlarm: async () => alarm, setAlarm: async (t: number) => void (alarm = t),
  },
};
vi.stubGlobal("WebSocketRequestResponsePair", class {});
vi.stubGlobal("WebSocketPair", class { 0 = new Socket(); 1 = new Socket(); });
const RealResponse = Response;
vi.stubGlobal("Response", class extends RealResponse {
  constructor(body: BodyInit | null, init: ResponseInit = {}) { super(body, init.status === 101 ? { ...init, status: 200 } : init); if (init.status === 101) Object.defineProperty(this, "status", { value: 101 }); }
});

type Room = { issue(r: string): Promise<string>; changed(id: string): Promise<void>; fetch(r: Request): Promise<Response>; webSocketMessage(ws: Socket, m: unknown): Promise<void>; alarm(): Promise<void> };
const { ChatRoom, connectChat } = (await import("../../cf/chat-room.mjs")) as { ChatRoom: new (c: unknown, e: unknown) => Room; connectChat(r: Request, u: URL, env: object): Promise<Response> };
const ask = (token: string, h: Record<string, string> = {}) => new Request("https://vintology.shop/ws/chat?room=agents", { headers: { upgrade: "websocket", origin: "https://vintology.shop", "sec-websocket-protocol": `vintology-chat, ${token}`, ...h } });

let room: Room;
beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  sockets.length = 0; stored.clear(); alarm = null;
  room = new ChatRoom(ctx, {});
});
const join = async (role: string) => { expect((await room.fetch(ask(await room.issue(role)))).status).toBe(101); return sockets.at(-1)!.ws; };

describe("chat room", () => {
  it("lets a code in once, and only for a minute", async () => {
    const token = await room.issue("customer");
    expect((await room.fetch(ask(token))).status).toBe(101);
    expect((await room.fetch(ask(token))).status).toBe(403);
    const late = await room.issue("customer");
    vi.advanceTimersByTime(61_000);
    expect((await room.fetch(ask(late))).status).toBe(403);
    expect((await room.fetch(ask("0".repeat(48)))).status).toBe(403);
    await expect(room.issue("owner")).rejects.toThrow();
  });
  it("tells everyone that something changed, and the other side about typing", async () => {
    const [c, a] = [await join("customer"), await join("agent")];
    await room.changed("abc");
    expect([c.sent, a.sent]).toEqual([['{"t":"changed","id":"abc"}'], ['{"t":"changed","id":"abc"}']]);
    await room.webSocketMessage(c, "typing");
    await room.webSocketMessage(c, "typing"); // too soon
    await room.webSocketMessage(c, '{"t":"changed"}'); // nothing else is passed on
    expect(a.sent.slice(1)).toEqual(['{"t":"typing"}']);
    expect(c.sent).toHaveLength(1);
    await room.webSocketMessage(c, "x".repeat(65));
    expect(c.closed).toBe(1009);
  });
  it("limits connections and ends them after two hours", async () => {
    for (let i = 0; i < 6; i++) await join("customer");
    expect((await room.fetch(ask(await room.issue("customer")))).status).toBe(429);
    vi.advanceTimersByTime(2 * 3_600_000 + 5_000);
    await room.alarm();
    expect(sockets.every((s) => s.ws.closed === 4001)).toBe(true);
    expect(stored.size).toBe(0);
  });
  it("refuses other websites, plain requests and strange rooms before a room is woken", async () => {
    const getByName = vi.fn(() => ({ fetch: async () => new Response("room") }));
    const go = (r: Request, q = "room=agents") => connectChat(r, new URL(`https://vintology.shop/ws/chat?${q}`), { CHAT: { getByName } });
    const t = "a".repeat(48);
    expect((await go(ask(t, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await go(ask(t, { upgrade: "" }))).status).toBe(426);
    expect((await go(ask("short"))).status).toBe(403);
    expect((await go(ask(t), "room=../x")).status).toBe(403);
    expect((await connectChat(ask(t), new URL("https://vintology.shop/ws/chat?room=agents"), {})).status).toBe(403);
    expect(getByName).not.toHaveBeenCalled();
    expect((await go(ask(t))).status).toBe(200);
  });
});
