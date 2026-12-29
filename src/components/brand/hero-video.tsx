"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * Full-bleed background loop for the homepage hero (docs/RESPONSIVE.md §7, §10).
 *
 * - The poster is a plain <picture> rendered on the server, so it is the LCP element
 *   and shows instantly. Phones get a portrait 432x768 version (currently a crop of the
 *   desktop clip; replace public/hero/hero-mobile.* with a native 9:16 render when available).
 * - The video is only attached once the page has loaded, so it never competes with the still,
 *   the text or the scripts for a phone's bandwidth, and never when the visitor prefers reduced
 *   motion, has data saver on, or is on a 2G connection: those visitors keep the still.
 * - It is silent, decorative (aria-hidden) and pauses while scrolled out of view.
 * - Files are served from our own origin, so the CSP's default-src 'self' covers them.
 */
const SOURCES = {
  mobile: { webm: "/hero/hero-mobile.webm", mp4: "/hero/hero-mobile.mp4" },
  desktop: { webm: "/hero/hero-desktop.webm", mp4: "/hero/hero-desktop.mp4" },
} as const;

type NetworkInformation = { saveData?: boolean; effectiveType?: string };
type Variant = keyof typeof SOURCES;

const REDUCE = "(prefers-reduced-motion: reduce)";
// Chosen once per page load: swapping files on resize would restart the download.
let chosen: Variant | undefined;

function getVariant(): Variant | null {
  if (document.readyState !== "complete" || window.matchMedia(REDUCE).matches) return null;
  const conn = (navigator as Navigator & { connection?: NetworkInformation }).connection;
  if (conn?.saveData || conn?.effectiveType === "slow-2g" || conn?.effectiveType === "2g") return null;
  chosen ??= window.matchMedia("(max-width: 767px)").matches ? "mobile" : "desktop";
  return chosen;
}

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(REDUCE);
  mql.addEventListener("change", onChange);
  window.addEventListener("load", onChange);
  return () => {
    mql.removeEventListener("change", onChange);
    window.removeEventListener("load", onChange);
  };
}

export function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null);
  // Server render and first paint use the still (null); turning on reduced motion removes the video.
  const variant = useSyncExternalStore(subscribe, getVariant, () => null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const v = ref.current;
    if (!v || !variant) return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) v.play().catch(() => {});
      else v.pause();
    });
    io.observe(v);
    return () => io.disconnect();
  }, [variant]);

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <picture>
        <source media="(max-width: 767px)" srcSet="/hero/hero-mobile.webp" type="image/webp" />
        {/* art-directed, pre-optimised still: the LCP element, served as-is */}
        <img src="/hero/hero-desktop.webp" alt="" fetchPriority="high" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
      </picture>
      {variant && (
        <video
          ref={ref}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${playing ? "opacity-100" : "opacity-0"}`}
          muted
          loop
          playsInline
          autoPlay
          preload="auto"
          disablePictureInPicture
          onPlaying={() => setPlaying(true)}
        >
          <source src={SOURCES[variant].webm} type="video/webm" />
          <source src={SOURCES[variant].mp4} type="video/mp4" />
        </video>
      )}
      {/* Contrast for the headline: darker where the text sits (left on desktop, top on phones). */}
      <div className="absolute inset-0 bg-gradient-to-b from-ink/85 via-ink/70 to-ink/80 md:bg-gradient-to-r md:from-ink/95 md:via-ink/80 md:to-ink/30" />
    </div>
  );
}
