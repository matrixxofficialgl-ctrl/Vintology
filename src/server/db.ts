import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { Pool, type PoolConfig } from "pg";
import { PrismaClient } from "@/generated/prisma/client";

/** True when running inside the Cloudflare Worker (set in wrangler.jsonc vars). */
export const onCloudflare = process.env.VT_RUNTIME === "cloudflare";

// ---- Cloudflare Workers: one client per isolate (AUD-04).
// Building a PrismaClient instantiates Prisma's ~3.4 MB WebAssembly query compiler. Doing
// that on every request cost hundreds of ms of CPU per page and, on the Workers CPU limit,
// produced Error 1102. The client is now reused for the life of the isolate.
//
// Requests must still not share anything that waits: when a request ends or its visitor
// leaves, the Worker drops its unfinished work, and whoever waited for it waits forever.
// So each request gets its own connections (ConnectionsPerRequest) and its own query
// batches (batchPerRequest). Hyperdrive does the real pooling.
const request = () => getCloudflareContext().ctx as object;

function perRequest<T>(make: () => T): () => T {
  const all = new WeakMap<object, T>();
  return () => {
    const key = request();
    let value = all.get(key);
    if (value === undefined) all.set(key, (value = make()));
    return value;
  };
}

/** Looks like one pool to Prisma, but hands every request a pool of its own. */
class ConnectionsPerRequest extends Pool {
  private own: () => Pool;
  constructor(config: PoolConfig) {
    super(config);
    this.own = perRequest(() => new Pool(config).on("error", (e) => console.error("[db] connection", e.message)));
    this.connect = ((...args: []) => this.own().connect(...args)) as Pool["connect"];
    this.query = ((...args: [string]) => this.own().query(...args)) as Pool["query"];
  }
}

type Loader = { options: unknown };
/**
 * Prisma collects the findUnique calls of one moment into one query, in a list that belongs
 * to the client. Here every request gets its own list. This is a private part of Prisma:
 * tests/unit/db-per-request.test.ts fails if an upgrade changes it.
 */
export function batchPerRequest<C>(client: C, scope: <T>(make: () => T) => () => T = perRequest): C {
  const handler = (client as { _requestHandler: { dataloader: Loader } })._requestHandler;
  const { constructor, options } = handler.dataloader;
  const own = scope(() => new (constructor as new (o: unknown) => Loader)(options));
  Object.defineProperty(handler, "dataloader", { get: own });
  return client;
}

const isolateClients = new Map<string, PrismaClient>();

function requestClient(): PrismaClient {
  const { connectionString } = getCloudflareContext().env.HYPERDRIVE;
  let client = isolateClients.get(connectionString);
  if (!client) {
    // A connection serves one query and is closed. A Worker may have 6 open per request.
    client = batchPerRequest(new PrismaClient({ adapter: new PrismaPg(new ConnectionsPerRequest({ connectionString, maxUses: 1, max: 5 })) }));
    isolateClients.set(connectionString, client);
  }
  return client;
}

// ---- Node.js (dev, tests, scripts): one long-lived client.
const globalForPrisma = globalThis as unknown as { __vtPrisma?: PrismaClient };

function nodeClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

export const db: PrismaClient = onCloudflare
  ? new Proxy({} as PrismaClient, {
      get(_target, prop) {
        const client = requestClient();
        const value = Reflect.get(client, prop, client);
        return typeof value === "function" ? value.bind(client) : value;
      },
    })
  : (globalForPrisma.__vtPrisma ?? nodeClient());
if (!onCloudflare && process.env.NODE_ENV !== "production") globalForPrisma.__vtPrisma = db;

export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
export type DbOrTx = PrismaClient | Tx;
