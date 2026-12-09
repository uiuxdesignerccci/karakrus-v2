import type { Portal } from "#shared/types/game";
export default defineNuxtPlugin(() => {
  const channels = new Map<
    string,
    {
      source: EventSource;
      timer: ReturnType<typeof setInterval>;
      callbacks: Set<() => unknown>;
    }
  >();
  return {
    provide: {
      live: {
        subscribe(portal: Portal, callback: () => unknown, roomId?: number) {
          const key = portal + ":" + (roomId ?? "all");
          let channel = channels.get(key);
          if (!channel) {
            const callbacks = new Set<() => unknown>();
            const notify = () =>
              callbacks.forEach((load) => {
                void Promise.resolve()
                  .then(load)
                  .catch(() => {});
              });
            const source = new EventSource(
              "/api/events?portal=" +
                portal +
                (roomId === undefined ? "" : "&room=" + roomId),
            );
            source.addEventListener("update", notify);
            source.addEventListener("chat", notify);
            source.addEventListener("open", notify);
            channel = { source, callbacks, timer: setInterval(notify, 10000) };
            channels.set(key, channel);
          }
          channel.callbacks.add(callback);
          return () => {
            channel.callbacks.delete(callback);
            if (!channel.callbacks.size) {
              channel.source.close();
              clearInterval(channel.timer);
              channels.delete(key);
            }
          };
        },
      },
    },
  };
});
