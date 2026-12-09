import { can } from "#shared/utils/permissions";
import type { Portal, Room, LobbyRoom } from "#shared/types/game";
export async function useRooms<P extends Portal = "player">(
  portal: P = "player" as P,
) {
  const api = useApi(portal);
  const { user } = useAccount(portal);
  const result = useAsyncData("rooms:" + portal, () =>
    portal === "admin" && !can(user.value, "rooms.view")
      ? Promise.resolve({
          rooms: [] as (P extends "admin" ? Room : LobbyRoom)[],
        })
      : api<{ rooms: (P extends "admin" ? Room : LobbyRoom)[] }>("/rooms"),
  );
  useLive(() => result.refresh(), portal);
  watch(
    () => user.value?.id,
    () => {
      result.clear();
      void result.refresh();
    },
  );
  await result;
  return {
    rooms: computed(() => result.data.value?.rooms || []),
    loaded: computed(() => !result.pending.value),
    error: result.error,
    refresh: result.refresh,
  };
}
