import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { PrismaClient } from "@/generated/prisma/client";

/** True when running inside the Cloudflare Worker (set in wrangler.jsonc vars). */
export const onCloudflare = process.env.VT_RUNTIME === "cloudflare";

function createClient(connectionString: string, perRequest: boolean) {
  // On Workers a socket may only be used by the request that opened it, so each
  // connection serves one query and goes back to Hyperdrive, which does the pooling.
  const adapter = new PrismaPg(perRequest ? { connectionString, maxUses: 1 } : { connectionString });
  return new PrismaClient({ adapter });
}

// ---- Cloudflare Workers: one client per isolate (AUD-04).
// Building a PrismaClient instantiates Prisma's ~3.4 MB WebAssembly query compiler. Doing
// that on every request cost hundreds of ms of CPU per page and, on the Workers CPU limit,
// produced Error 1102. The client is now reused for the life of the isolate. Sockets are
// still never shared between requests: the pool closes each connection after one query
// (maxUses: 1), so every query opens its own connection inside the request that runs it,
// and Hyperdrive does the real pooling.
const isolateClients = new Map<string, PrismaClient>();

function requestClient(): PrismaClient {
  const { connectionString } = getCloudflareContext().env.HYPERDRIVE;
  let client = isolateClients.get(connectionString);
  if (!client) {
    client = createClient(connectionString, true);
    isolateClients.set(connectionString, client);
  }
  return client;
}

// ---- Node.js (dev, tests, scripts): one long-lived client.
const globalForPrisma = globalThis as unknown as { __vtPrisma?: PrismaClient };

function nodeClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  return createClient(connectionString, false);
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
