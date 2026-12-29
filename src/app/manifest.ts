import type { MetadataRoute } from "next";

// PWA manifest — "Add to Home Screen" / install shortcut is named Vintology.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Vintology",
    short_name: "Vintology",
    description:
      "Vintology is a premium marketplace to discover, bargain, buy and sell — new and pre-loved products, classifieds, trusted stores and local services.",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0f0e0c",
    theme_color: "#0f0e0c",
    // Crown and V on solid black. Sizes must match the files, and phones crop "maskable" ones to a circle.
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
