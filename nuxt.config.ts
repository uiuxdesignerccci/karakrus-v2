export default defineNuxtConfig({
  compatibilityDate: "2026-11-05",
  modules: ["@nuxtjs/color-mode"],
  css: [
    "@fontsource/dm-sans/400.css",
    "@fontsource/dm-sans/500.css",
    "@fontsource/dm-sans/600.css",
    "@fontsource/dm-sans/700.css",
    "@fontsource/montserrat/600.css",
    "@fontsource/montserrat/700.css",
    "@fontsource/montserrat/800.css",
    "@fontsource/montserrat/900.css",
    "@fontsource/manrope/400.css",
    "@fontsource/manrope/500.css",
    "@fontsource/manrope/600.css",
    "@fontsource/manrope/800.css",
    "~/assets/css/main.css",
    "~/assets/css/streams.css",
    "~/assets/css/notifications.css",
  ],
  devtools: { enabled: false },
  runtimeConfig: {
    public: {
      backgroundAudioEnabled: true,
    },
  },
  nitro: {
    preset: process.env.VERCEL ? "vercel" : "node-server",
    esbuild: { options: { target: "node24" } },
  },
  // The theme toggle drives Nuxt's color mode; the choice persists under the same key the original UI used.
  colorMode: {
    preference: "system",
    fallback: "light",
    classSuffix: "",
    storageKey: "kk-theme",
  },
  app: {
    head: {
      title: "Kara Krus · The live coin club",
      htmlAttrs: { lang: "en" },
      meta: [
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        { name: "color-scheme", content: "light dark" },
        { name: "theme-color", content: "#f4f0ff" },
        {
          name: "description",
          content:
            "Kara Krus — a front-row seat to the flip. Join live coin toss rooms with coins.",
        },
      ],
      link: [
        { rel: "manifest", href: "/manifest.webmanifest" },
        { rel: "icon", type: "image/png", href: "/favicon.png" },
        { rel: "apple-touch-icon", href: "/logo-mark.png" },
      ],
    },
  },
  typescript: { strict: true },
});
