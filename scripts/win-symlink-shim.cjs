/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS preload, must use require() */
// Windows-only build shim (preloaded via NODE_OPTIONS by scripts/cf-build.mjs).
// OpenNext symlinks traced node_modules folders; creating symlinks on Windows
// needs Developer Mode or admin rights. Directory junctions need neither, and
// file links can simply be copied.
const fs = require("node:fs");
const path = require("node:path");

if (process.platform === "win32") {
  const original = fs.symlinkSync;
  fs.symlinkSync = function symlinkSync(target, linkPath, type) {
    try {
      return original.call(fs, target, linkPath, type);
    } catch (err) {
      if (err.code !== "EPERM") throw err;
      const absTarget = path.resolve(path.dirname(String(linkPath)), String(target));
      if (fs.statSync(absTarget).isDirectory()) return original.call(fs, absTarget, linkPath, "junction");
      return fs.copyFileSync(absTarget, linkPath);
    }
  };
  // propagate to ESM named imports (import { symlinkSync } from "node:fs")
  require("node:module").syncBuiltinESMExports();
}
