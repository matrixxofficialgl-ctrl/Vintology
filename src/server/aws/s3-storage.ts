import "server-only";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Storage } from "../storage";
import { mimeFor } from "../storage";

const REGION = process.env.UPLOADS_REGION ?? "ap-southeast-1";
const s3 = new S3Client({ region: REGION });
const PUBLIC_BUCKET = process.env.UPLOADS_BUCKET ?? "";
// Verification documents live in a separate, private bucket. Falling back to
// the public bucket would expose them to anyone with the object URL, so in
// production a missing PRIVATE_UPLOADS_BUCKET fails closed (upload refused)
// instead of silently writing identity documents to the public bucket.
const PRIVATE_BUCKET = process.env.PRIVATE_UPLOADS_BUCKET ?? "";

function privateBucket(): string {
  if (PRIVATE_BUCKET) return PRIVATE_BUCKET;
  if (process.env.NODE_ENV === "production") {
    throw new Error("PRIVATE_UPLOADS_BUCKET is not configured; refusing to store a private document.");
  }
  return PUBLIC_BUCKET; // local development only
}

function relativeKey(ext: string) {
  const d = new Date();
  return path.posix.join(
    String(d.getFullYear()),
    String(d.getMonth() + 1).padStart(2, "0"),
    `${randomUUID()}.${ext}`,
  );
}

export class S3Storage implements Storage {
  async put(kind: "public" | "private", bytes: Buffer, ext: string, ownerId?: string) {
    const rel = relativeKey(ext);
    const key = kind === "public" ? `uploads/${rel}` : ownerId ? `private/${ownerId}/${rel}` : `private/${rel}`;
    await s3.send(
      new PutObjectCommand({
        Bucket: kind === "public" ? PUBLIC_BUCKET : privateBucket(),
        Key: key,
        Body: bytes,
        ContentType: mimeFor(key),
        // Public media is immutable (random key per upload); private documents
        // get no ACL and are only reachable through presigned URLs.
        ...(kind === "public"
          ? { ACL: "public-read" as const, CacheControl: "public, max-age=31536000, immutable" }
          : { CacheControl: "private, no-store" }),
      }),
    );
    const publicUrl =
      kind === "public"
        ? `${process.env.UPLOADS_CDN_URL ?? `https://${PUBLIC_BUCKET}.s3.${REGION}.amazonaws.com`}/${key}`
        : null;
    return { key, url: publicUrl };
  }

  /** Generate a presigned URL for private documents (admin/seller verification). */
  async presign(key: string, expiresIn = 3600): Promise<string> {
    return getSignedUrl(s3, new GetObjectCommand({ Bucket: privateBucket(), Key: key }), { expiresIn });
  }

  async read(key: string) {
    if (!key.startsWith("private/") || key.includes("..")) return null;
    try {
      const file = await s3.send(new GetObjectCommand({ Bucket: privateBucket(), Key: key }));
      return (await file.Body?.transformToByteArray()) ?? null;
    } catch (e) {
      if (e instanceof Error && e.name === "NoSuchKey") return null;
      throw e;
    }
  }
}
