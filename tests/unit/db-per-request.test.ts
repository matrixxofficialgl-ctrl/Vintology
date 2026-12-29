import { describe, expect, it, vi } from "vitest";
import { PrismaPg } from "@prisma/adapter-pg";

vi.mock("server-only", () => ({}));
vi.stubEnv("DATABASE_URL", "postgresql://nobody@localhost:1/none"); // never connected to
const { batchPerRequest } = await import("@/server/db");
const { PrismaClient } = await import("@/generated/prisma/client");

type Loader = { batches: Record<string, unknown[]>; request(r: unknown): Promise<unknown> };
type Internals = { _requestHandler: { dataloader: Loader } };

describe("Prisma on Workers: requests don't wait for each other", () => {
  it("gives every request its own query batch", () => {
    const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: "postgresql://nobody@localhost:1/none" }) });
    const shared = (client as unknown as Internals)._requestHandler.dataloader;
    expect(shared.batches).toEqual({});
    expect(typeof shared.request).toBe("function");

    let current = "a";
    const loaders = new Map<string, unknown>();
    batchPerRequest(client, <T,>(make: () => T) => () => {
      if (!loaders.has(current)) loaders.set(current, make());
      return loaders.get(current) as T;
    });
    const read = () => (client as unknown as Internals)._requestHandler.dataloader;
    const a = read();
    expect(read()).toBe(a);
    current = "b";
    const b = read();
    expect(b).not.toBe(a);
    expect(b.batches).not.toBe(a.batches);
    expect(Object.getPrototypeOf(b)).toBe(Object.getPrototypeOf(shared));
  });
});
