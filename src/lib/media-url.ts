/**
 * Where public images may live: this site, or the AWS bucket/CDN that
 * next/image is allowed to load (keep in step with images.remotePatterns).
 */
const AWS_MEDIA = /^https:\/\/[a-z0-9.-]+\.(?:s3\.[a-z0-9-]+\.amazonaws\.com|cloudfront\.net)\/uploads\//;

export function isMediaUrl(u: string): boolean {
  if (/^\/(uploads|demo)\//.test(u)) return true;
  const cdn = process.env.UPLOADS_CDN_URL;
  return AWS_MEDIA.test(u) || (!!cdn && u.startsWith(`${cdn}/uploads/`));
}
