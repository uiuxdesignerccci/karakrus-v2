import { createSoundPlayer } from "~/utils/sound";

export default defineNuxtPlugin((nuxtApp) => {
  const router = useRouter();
  const muted = useState("sound-muted", () => false);
  const backgroundAudioEnabled =
    String(useRuntimeConfig().public.backgroundAudioEnabled) === "true";
  const playerRoute = (path: string) => !/^\/admin(?:\/|\.html|$)/.test(path);
  const sound = createSoundPlayer(
    () =>
      !muted.value &&
      playerRoute(router.currentRoute.value.path) &&
      (backgroundAudioEnabled || document.visibilityState === "visible"),
  );

  function syncVisibility() {
    if (!backgroundAudioEnabled && document.visibilityState !== "visible")
      sound.silence();
  }

  const unlock = () => {
    void sound.unlock();
  };
  function click(event: MouseEvent) {
    if (!event.isTrusted || event.button !== 0 || event.defaultPrevented)
      return;
    const control =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>(
            "button, a[href], summary, [role='button'], input[type='checkbox'], input[type='radio']",
          )
        : null;
    if (
      !control ||
      control.closest("[disabled], [aria-disabled='true'], [data-sound-toggle]")
    )
      return;
    if (
      control instanceof HTMLAnchorElement &&
      control.origin === location.origin &&
      (!control.target || control.target === "_self") &&
      !control.hasAttribute("download")
    )
      return;
    void sound.unlock().then(() => sound.play("click"));
  }
  const unwatch = watch(
    muted,
    (value) => {
      if (value) sound.silence();
    },
    { flush: "sync" },
  );
  const removeRouteHook = router.afterEach((to, from, failure) => {
    if (failure || to.fullPath === from.fullPath) return;
    sound.silence();
    if (from.matched.length && playerRoute(from.path)) sound.play("navigate");
  });

  nuxtApp.hook("app:mounted", () => {
    try {
      muted.value = localStorage.getItem("kk-sound-muted") === "true";
    } catch {
      // Keep the default when browser storage is unavailable.
    }
    document.addEventListener("pointerup", unlock, true);
    document.addEventListener("keydown", unlock, true);
    document.addEventListener("click", click);
    document.addEventListener("visibilitychange", syncVisibility);
  });
  function cleanup() {
    document.removeEventListener("pointerup", unlock, true);
    document.removeEventListener("keydown", unlock, true);
    document.removeEventListener("click", click);
    document.removeEventListener("visibilitychange", syncVisibility);
    removeRouteHook();
    unwatch();
    sound.dispose();
  }
  nuxtApp.vueApp.onUnmount(cleanup);
  if (import.meta.hot) import.meta.hot.dispose(cleanup);

  return { provide: { sound } };
});
