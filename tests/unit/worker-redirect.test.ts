import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The Worker imports build output, so run its fetch handler with those imports replaced.
const source = readFileSync("cf/worker.mjs", "utf8")
  .replace(/^import .*$/gm, "")
  .replace(/^export \{.*$/gm, "")
  .replace("export default worker;", "return worker;");
const worker = new Function("queryCompiler", "handler", source)(null, { fetch: async () => new Response("page") }) as { fetch(r: Request, env: object, ctx: object): Promise<Response> };
const get = (url: string) => worker.fetch(new Request(url), {}, {});

describe("one canonical address", () => {
  it.each(["http://vintology.shop/category/watches?page=2", "http://www.vintology.shop/category/watches?page=2", "https://www.vintology.shop/category/watches?page=2"])("%s redirects once", async (url) => {
    const res = await get(url);
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://vintology.shop/category/watches?page=2");
  });
  it("serves https and local development directly", async () => {
    expect((await get("https://vintology.shop/")).status).toBe(200);
    expect((await get("http://localhost:8787/")).status).toBe(200);
  });
});
