export function useRoomFullscreen() {
  const roomFullscreen = ref(false);
  const videoFullscreen = ref(false);
  const busy = ref(false);
  let videoHost: HTMLElement | null = null;
  let roomTrigger: HTMLElement | null = null;
  let videoTrigger: HTMLElement | null = null;
  let nativeRoom = false;
  let nativeVideo = false;
  let disposed = false;
  let scrollTop = 0;

  useHead(() => ({
    htmlAttrs: {
      class: {
        "player-room-fullscreen": roomFullscreen.value,
        "player-video-fullscreen": videoFullscreen.value,
      },
    },
  }));

  watch(
    () => roomFullscreen.value || videoFullscreen.value,
    (active) => {
      if (!import.meta.client) return;
      if (active) scrollTop = window.scrollY;
      else if (!disposed)
        void nextTick(() => {
          if (!disposed) window.scrollTo(0, scrollTop);
        });
    },
    { flush: "sync" },
  );

  async function request(target: HTMLElement, kind: "room" | "video") {
    if (!target.requestFullscreen) return;
    busy.value = true;
    if (kind === "room") nativeRoom = true;
    else nativeVideo = true;
    try {
      await target.requestFullscreen();
      if (
        disposed ||
        !(kind === "room" ? roomFullscreen.value : videoFullscreen.value)
      ) {
        if (document.fullscreenElement === target)
          await document.exitFullscreen();
      }
    } catch {
      // Keep the viewport layout when browser fullscreen is unavailable or denied.
      if (kind === "room") nativeRoom = false;
      else nativeVideo = false;
    } finally {
      busy.value = false;
    }
  }

  async function exitVideo() {
    const exitNative = nativeVideo && document.fullscreenElement === videoHost;
    nativeVideo = false;
    if (exitNative) await document.exitFullscreen().catch(() => {});
    videoFullscreen.value = false;
    await nextTick();
    if (!disposed) videoTrigger?.focus({ preventScroll: true });
  }

  async function exit() {
    const owned = nativeRoom || nativeVideo;
    nativeRoom = nativeVideo = false;
    videoFullscreen.value = roomFullscreen.value = false;
    if (owned) {
      // A video can be stacked above the document's room fullscreen entry.
      while (
        document.fullscreenElement &&
        (document.fullscreenElement === videoHost ||
          document.fullscreenElement === document.documentElement)
      ) {
        try {
          await document.exitFullscreen();
        } catch {
          break;
        }
      }
    }
    await nextTick();
    if (!disposed) roomTrigger?.focus({ preventScroll: true });
  }

  async function toggleRoom() {
    if (busy.value) return;
    if (roomFullscreen.value) return exit();
    roomTrigger = document.activeElement as HTMLElement | null;
    roomFullscreen.value = true;
    await request(document.documentElement, "room");
  }

  async function toggleVideo(host: HTMLElement) {
    if (busy.value) return;
    if (videoFullscreen.value) return exitVideo();
    videoHost = host;
    videoTrigger = document.activeElement as HTMLElement | null;
    videoFullscreen.value = true;
    await request(host, "video");
    await nextTick();
    if (!disposed && videoFullscreen.value)
      host.querySelector<HTMLButtonElement>(".video-exit")?.focus();
  }

  function sync() {
    if (nativeVideo && document.fullscreenElement !== videoHost) {
      nativeVideo = false;
      videoFullscreen.value = false;
      void nextTick(() => videoTrigger?.focus({ preventScroll: true }));
    }
    if (nativeRoom && !document.fullscreenElement) {
      nativeRoom = false;
      videoFullscreen.value = roomFullscreen.value = false;
      void nextTick(() => roomTrigger?.focus({ preventScroll: true }));
    }
  }

  function onKey(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (document.querySelector('[aria-modal="true"]')) return;
    if (videoFullscreen.value && !nativeVideo) {
      event.preventDefault();
      void exitVideo();
    } else if (!videoFullscreen.value && roomFullscreen.value && !nativeRoom) {
      event.preventDefault();
      void exit();
    }
  }

  onMounted(() => {
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("keydown", onKey, true);
  });
  onBeforeUnmount(() => {
    disposed = true;
    document.removeEventListener("fullscreenchange", sync);
    document.removeEventListener("keydown", onKey, true);
    void exit();
  });

  return {
    roomFullscreen,
    videoFullscreen,
    busy,
    toggleRoom,
    toggleVideo,
    exit,
  };
}
