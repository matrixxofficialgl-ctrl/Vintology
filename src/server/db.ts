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

// ---- Cloudflare Workers: one client per request, keyed by the request's ExecutionContext.
const perRequest = new WeakMap<object, PrismaClient>();

function requestClient(): PrismaClient {
  const { env, ctx } = getCloudflareContext();
  let client = perRequest.get(ctx);
  if (!client) {
    client = createClient(env.HYPERDRIVE.connectionString, true);
    perRequest.set(ctx, client);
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
