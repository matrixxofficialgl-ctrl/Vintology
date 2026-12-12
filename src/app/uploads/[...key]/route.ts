import { getCloudflareContext } from "@opennextjs/cloudflare";
import { onCloudflare } from "@/server/db";
import { mimeFor } from "@/server/storage";

const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;

/**
 * Public media from R2 (production). In local development the same URLs are
 * served straight from public/uploads, so this handler only answers misses.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const { key } = await params;
  if (!onCloudflare || key.length === 0 || !key.every((s) => SAFE_SEGMENT.test(s) && s !== "." && s !== "..")) {
    return new Response("Not found", { status: 404 });
  }
  const objectKey = `uploads/${key.join("/")}`;
  const { env } = getCloudflareContext();
  const object = await env.UPLOADS.get(objectKey);
  if (!object) return new Response("Not found", { status: 404 });
  return new Response(object.body, {
    headers: {
      "Content-Type": object.httpMetadata?.contentType ?? mimeFor(objectKey),
      // keys are random UUIDs and never overwritten
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      ETag: object.httpEtag,
    },
  });
}
