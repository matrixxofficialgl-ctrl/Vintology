"use client";

import NextLink from "next/link";
import { useState, type ComponentProps } from "react";

/**
 * Site-wide <Link>: prefetches on intent (hover, keyboard focus or touch) instead of
 * whenever a link scrolls into view.
 *
 * Why (AUD-04): every page here is dynamic, so each viewport prefetch is a full server
 * render on the Worker. Production logs showed two thirds of all Worker invocations were
 * prefetches of pages nobody opened, which used up the CPU allowance and produced
 * Error 1102 / 503 during longer browsing sessions. Prefetching on intent keeps
 * navigation quick (the request starts ~100–300 ms before the click) without rendering
 * every link on the page.
 *
 * An explicit `prefetch` prop still wins, e.g. prefetch={false} for payment redirects.
 */
export default function Link({ prefetch, onMouseEnter, onFocus, onTouchStart, ...props }: ComponentProps<typeof NextLink>) {
  const [intent, setIntent] = useState(false);
  const explicit = prefetch !== undefined && prefetch !== null;
  return (
    <NextLink
      {...props}
      prefetch={explicit ? prefetch : intent ? null : false}
      onMouseEnter={(e) => (setIntent(true), onMouseEnter?.(e))}
      onFocus={(e) => (setIntent(true), onFocus?.(e))}
      onTouchStart={(e) => (setIntent(true), onTouchStart?.(e))}
    />
  );
}
