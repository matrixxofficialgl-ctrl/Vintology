import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * AUD-02 regression guard. An effect written as an expression arrow returns whatever the
 * expression returns, and React calls a returned value as the cleanup function. Browser
 * APIs change: Element.scrollIntoView() now returns a Promise in Chrome, and
 * `useEffect(() => el.scrollIntoView(), …)` crashed the whole page. Effects must use a
 * block body (or explicitly return a cleanup function).
 */
function* sourceFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* sourceFiles(p);
    else if (/\.(tsx?|jsx?)$/.test(name)) yield p;
  }
}

describe("React effects", () => {
  it("never return the value of an expression-bodied arrow", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles("src")) {
      const lines = readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((line, i) => {
        // useEffect(() => something…   — but `() => {` (block) and `() => () =>` (cleanup) are fine
        if (/use(Layout|Insertion)?Effect\(\s*\(\)\s*=>\s*(?!\{|\(\)\s*=>)\S/.test(line)) offenders.push(`${file}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
