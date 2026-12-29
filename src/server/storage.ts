import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { onCloudflare } from "./db";

/**
 * File storage adapter. Local disk in development; Cloudflare R2 in production
 * (binding UPLOADS). Public media is served by /uploads/[...key]; verification
 * documents are stored under private/ and never get a public URL.
 */
export interface Storage {
  /**
   * `ownerId` binds a private upload to its uploader: the key becomes
   * private/<ownerId>/… so a later submission can prove ownership from the
   * key alone (no extra table). Public media keys are unchanged.
   */
  put(kind: "public" | "private", bytes: Buffer, ext: string, ownerId?: string): Promise<{ key: string; url: string | null }>;
  /** Short-lived signed URL for a private key, or null where the backend cannot sign (R2/local). */
  presign(key: string, expiresIn?: number): Promise<string | null>;
  /** Content of a private file, or null when it's gone. The caller checks who may see it. */
  read(key: string): Promise<Uint8Array | null>;
}

const isPrivateKey = (key: string) => key.startsWith("private/") && !key.includes("..");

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

export function mimeFor(key: string) {
  const ext = key.split(".").pop()?.toLowerCase();
  return SIGNATURES.find((s) => s.ext === ext)?.mime ?? "application/octet-stream";
}

function relativeKey(ext: string) {
  const d = new Date();
  return path.posix.join(String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, "0"), `${randomUUID()}.${ext}`);
}

class LocalStorage implements Storage {
  async put(kind: "public" | "private", bytes: Buffer, ext: string, ownerId?: string) {
    const rel = relativeKey(ext);
    const root = kind === "public" ? path.join(process.cwd(), "public", "uploads") : path.join(process.cwd(), ".data", "private-uploads");
    const full = path.join(root, rel);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, bytes, { flag: "wx" });
    if (kind === "public") return { key: `uploads/${rel}`, url: `/uploads/${rel}` };
    return { key: ownerId ? `private/${ownerId}/${rel}` : `private/${rel}`, url: null };
  }
  async presign() {
    return null; // local files have no signed-URL mechanism (development only)
  }
  async read(key: string) {
    if (!isPrivateKey(key)) return null;
    // put() stores year/month/file; the key may also name the owner
    return readFile(path.join(process.cwd(), ".data", "private-uploads", ...key.split("/").slice(-3))).catch(() => null);
  }
}

class R2Storage implements Storage {
  async put(kind: "public" | "private", bytes: Buffer, ext: string, ownerId?: string) {
    const rel = relativeKey(ext);
    const key = kind === "public" ? `uploads/${rel}` : ownerId ? `private/${ownerId}/${rel}` : `private/${rel}`;
    const { env } = getCloudflareContext();
    await env.UPLOADS.put(key, bytes, { httpMetadata: { contentType: mimeFor(key) } });
    return { key, url: kind === "public" ? `/${key}` : null };
  }
  async presign() {
    // R2 presigning needs S3-API credentials, which the Worker binding does
    // not provide. Admins see the storage key until those are configured.
    return null;
  }
  async read(key: string) {
    if (!isPrivateKey(key)) return null;
    const file = await getCloudflareContext().env.UPLOADS.get(key);
    return file ? new Uint8Array(await new Response(file.body).arrayBuffer()) : null;
  }
}

// AWS runtime: use S3 adapter when VT_RUNTIME=aws
// Import is dynamic so the AWS SDK is never bundled into the Cloudflare Worker build.
let _storage: Storage | null = null;

async function resolveStorage(): Promise<Storage> {
  if (_storage) return _storage;
  if (onCloudflare) {
    _storage = new R2Storage();
  } else if (process.env.VT_RUNTIME === "aws") {
    const { S3Storage } = await import("./aws/s3-storage");
    _storage = new S3Storage();
  } else {
    _storage = new LocalStorage();
  }
  return _storage;
}

export const storage: Storage = {
  async put(kind, bytes, ext, ownerId) {
    return (await resolveStorage()).put(kind, bytes, ext, ownerId);
  },
  async presign(key, expiresIn) {
    return (await resolveStorage()).presign(key, expiresIn);
  },
  async read(key) {
    return (await resolveStorage()).read(key);
  },
};
