import "server-only";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Storage } from "../storage";
import { mimeFor } from "../storage";

const s3 = new S3Client({ region: process.env.UPLOADS_REGION ?? "ap-southeast-2" });
const BUCKET = process.env.UPLOADS_BUCKET ?? "";

function relativeKey(ext: string) {
  const d = new Date();
  return path.posix.join(
    String(d.getFullYear()),
    String(d.getMonth() + 1).padStart(2, "0"),
    `${randomUUID()}.${ext}`,
  );
}

export class S3Storage implements Storage {
  async put(kind: "public" | "private", bytes: Buffer, ext: string) {
    const rel = relativeKey(ext);
    const key = kind === "public" ? `uploads/${rel}` : `private/${rel}`;
    await s3.send(
      new PutObjectCommand({
        Bucket: BUCKET,
        Key: key,
        Body: bytes,
        ContentType: mimeFor(key),
        // Public uploads are readable; private ones are not
        ...(kind === "public" ? { ACL: "public-read" } : {}),
      }),
    );
    // Public URL served via CloudFront (or S3 public URL); private = presigned URL on demand
    const publicUrl = kind === "public"
      ? `${process.env.UPLOADS_CDN_URL ?? `https://${BUCKET}.s3.ap-southeast-2.amazonaws.com`}/${key}`
      : null;
    return { key, url: publicUrl };
  }

  /** Generate a presigned URL for private documents (admin/seller verification). */
  async presign(key: string, expiresIn = 3600): Promise<string> {
    return getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn });
  }
}