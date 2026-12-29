import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

/** Width and height from a PNG's header. */
const size = (src: string) => {
  const png = readFileSync(`public${src}`);
  return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
};

describe("home screen shortcut", () => {
  it("is named Vintology", () => {
    expect(manifest()).toMatchObject({ name: "Vintology", short_name: "Vintology" });
  });

  it("declares each icon's real size, for normal and round icons", () => {
    const icons = manifest().icons!;
    for (const i of icons) expect(size(i.src), i.src).toBe(i.sizes);
    for (const purpose of ["any", "maskable"]) expect(icons.filter((i) => i.purpose === purpose).map((i) => i.sizes)).toEqual(["192x192", "512x512"]);
    expect(size("/icons/apple-180.png")).toBe("180x180");
  });
});
