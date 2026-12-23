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
    icons: [
      { src: "/icon.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
