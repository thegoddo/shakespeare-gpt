import type { MetadataRoute } from "next";

// Web app manifest (/manifest.webmanifest): lets the site be installed as an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Shakespeare GPT",
    short_name: "Shakespeare",
    description: "A tiny GPT that writes in Shakespeare's style, running in your browser.",
    start_url: "/",
    display: "standalone",
    background_color: "#0a0a0a",
    theme_color: "#0a0a0a",
    categories: ["education", "entertainment"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
