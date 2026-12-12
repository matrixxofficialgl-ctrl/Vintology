import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

/**
 * File storage adapter. Local disk in development; swap for an S3/R2/GCS
 * implementation (CDN-fronted for public media, private bucket + signed URLs
 * for verification documents) without changing callers.
 */
export interface Storage {
  put(kind: "public" | "private", bytes: Buffer, ext: string): Promise<{ key: string; url: string | null }>;
}

const SIGNATURES: { ext: string; mime: string; test: (b: Buffer) => boolean }[] = [
  { ext: "jpg", mime: "image/jpeg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: "png", mime: "image/png", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: "webp", mime: "image/webp", test: (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" },
  { ext: "gif", mime: "image/gif", test: (b) => b.subarray(0, 6).toString() === "GIF87a" || b.subarray(0, 6).toString() === "GIF89a" },
  { ext: "pdf", mime: "application/pdf", test: (b) => b.subarray(0, 5).toString() === "%PDF-" },
];

/** Detect type from magic bytes — never trust the client's filename or MIME type. */
export function sniff(bytes: Buffer) {
  return SIGNATURES.find((s) => s.test(bytes)) ?? null;
}

class LocalStorage implements Storage {
  async put(kind: "public" | "private", bytes: Buffer, ext: string) {
    const d = new Date();
    const rel = path.posix.join(String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, "0"), `${randomUUID()}.${ext}`);
    const root = kind === "public" ? path.join(process.cwd(), "public", "uploads") : path.join(process.cwd(), ".data", "private-uploads");
    const full = path.join(root, rel);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, bytes, { flag: "wx" });
    return kind === "public" ? { key: `uploads/${rel}`, url: `/uploads/${rel}` } : { key: `private/${rel}`, url: null };
  }
}

export const storage: Storage = new LocalStorage();
