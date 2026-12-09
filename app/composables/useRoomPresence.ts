import type { Room } from "#shared/types/game";

export function useRoomPresence(room: Ref<Room | null>) {
  const { user } = useAccount("player");
  let stop: (() => void) | undefined;
  let unwatch: (() => void) | undefined;
  onMounted(() => {
    unwatch = watch(
      [() => room.value?.id, () => user.value?.id],
      ([roomId, userId]) => {
        stop?.();
        stop = undefined;
        if (!roomId || !userId || user.value?.role !== "player") return;
        const client_id = crypto.randomUUID();
        const path = `/api/rooms/${roomId}/presence`;
        let active = true;
        let pending = Promise.resolve();
        const send = (leaving = false) =>
          fetch(path, {
            method: leaving ? "DELETE" : "POST",
            headers: {
              "Content-Type": "application/json",
              "X-KK-Portal": "player",
            },
            body: JSON.stringify({ client_id }),
            keepalive: leaving,
          }).then(() => {});
        const refresh = () => {
          // Serialize a late heartbeat with departure so it cannot rejoin a closed tab.
          pending = pending
            .then(() => (active ? send() : undefined))
            .catch(() => {});
        };
        const leave = () => {
          if (!active) return;
          active = false;
          void send(true).catch(() => {});
          void pending.then(() => send(true)).catch(() => {});
        };
        const resume = () => {
          active = true;
          refresh();
        };
        refresh();
        const timer = setInterval(refresh, 10000);
        window.addEventListener("pagehide", leave);
        window.addEventListener("pageshow", resume);
        window.addEventListener("focus", refresh);
        stop = () => {
          clearInterval(timer);
          window.removeEventListener("pagehide", leave);
          window.removeEventListener("pageshow", resume);
          window.removeEventListener("focus", refresh);
          leave();
        };
      },
      { immediate: true },
    );
  });
  onBeforeUnmount(() => {
    unwatch?.();
    stop?.();
  });
}
