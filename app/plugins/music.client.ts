export default defineNuxtPlugin((nuxtApp) => {
  const router = useRouter();
  const { muted, volume } = useBackgroundMusic();
  const backgroundAudioEnabled =
    String(useRuntimeConfig().public.backgroundAudioEnabled) === "true";
  let music: HTMLAudioElement | undefined;
  let activated = false;
  const allowed = () =>
    !/^\/(?:admin(?:\/|\.html|$)|rooms(?:\/|$))/.test(
      router.currentRoute.value.path,
    );

  function sync() {
    if (
      !activated ||
      !allowed() ||
      muted.value ||
      volume.value === 0 ||
      (!backgroundAudioEnabled && document.visibilityState !== "visible")
    ) {
      music?.pause();
      return;
    }
    if (!music) {
      music = new Audio("/audio/background-music.mp3");
      music.loop = true;
      music.preload = "none";
    }
    music.volume = volume.value / 1000;
    if (music.paused) void music.play().catch(() => {});
  }
  function activate(event: Event) {
    if (!event.isTrusted) return;
    if (
      event.type === "keydown" &&
      event.target instanceof Element &&
      event.target.closest("[data-music-mute]")
    )
      return;
    activated = true;
    sync();
  }
  const unwatch = watch(
    [muted, volume, () => router.currentRoute.value.path],
    sync,
    { flush: "sync" },
  );
  nuxtApp.hook("app:mounted", () => {
    try {
      muted.value = localStorage.getItem("kk-music-muted") === "true";
      const stored = localStorage.getItem("kk-music-volume");
      const value = stored === null ? 50 : Number(stored);
      if (Number.isFinite(value) && value >= 0 && value <= 100)
        volume.value = value;
    } catch {
      // Use the defaults when storage is unavailable.
    }
    document.addEventListener("click", activate);
    document.addEventListener("keydown", activate);
    document.addEventListener("visibilitychange", sync);
  });
  function cleanup() {
    document.removeEventListener("click", activate);
    document.removeEventListener("keydown", activate);
    document.removeEventListener("visibilitychange", sync);
    unwatch();
    music?.pause();
    music?.removeAttribute("src");
    music?.load();
  }
  nuxtApp.vueApp.onUnmount(cleanup);
  if (import.meta.hot) import.meta.hot.dispose(cleanup);
});
