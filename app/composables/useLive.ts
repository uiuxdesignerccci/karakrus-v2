import type { Portal } from "#shared/types/game";
export function useLive(
  load: () => unknown,
  portal: Portal = "player",
  roomId?: number,
) {
  if (import.meta.server) return;
  const { $live } = useNuxtApp();
  let unsubscribe: (() => void) | undefined;
  onMounted(() => {
    unsubscribe = $live.subscribe(portal, load, roomId);
  });
  onScopeDispose(() => unsubscribe?.());
}
