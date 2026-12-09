import type {
  NotificationPage,
  PlayerNotification,
} from "#shared/types/notifications";

export function useNotifications() {
  const { user } = useAccount("player");
  const api = useApi("player");
  const route = useRoute();
  const { enqueue: enqueueResult } = useResultEffects();
  const state = useState("player-notification-state", () => ({
    owner: null as number | null,
    generation: 0,
    readRevision: 0,
    items: [] as PlayerNotification[],
    toasts: [] as PlayerNotification[],
    unreadCount: 0,
    latestId: 0,
    nextCursor: null as number | null,
    initialized: false,
    loading: false,
    loadingMore: false,
    error: "",
  }));
  function reset() {
    state.value = {
      owner: user.value?.role === "player" ? user.value.id : null,
      generation: state.value.generation + 1,
      readRevision: 0,
      items: [],
      toasts: [],
      unreadCount: 0,
      latestId: 0,
      nextCursor: null,
      initialized: false,
      loading: false,
      loadingMore: false,
      error: "",
    };
  }
  async function load(older = false) {
    const owner = user.value?.role === "player" ? user.value.id : null;
    if (state.value.owner !== owner) reset();
    if (
      !owner ||
      state.value.loadingMore ||
      state.value.loading ||
      (older && !state.value.nextCursor)
    )
      return;
    const generation = state.value.generation;
    const readRevision = state.value.readRevision;
    const cursor = older ? state.value.nextCursor : null;
    if (older) state.value.loadingMore = true;
    else state.value.loading = true;
    try {
      const page = await api<NotificationPage>(
        "/notifications" + (cursor ? `?before=${cursor}` : ""),
      );
      const readStates = new Map<number, number | null>();
      if (!older && state.value.initialized) {
        const pageIds = new Set(page.items.map((item) => item.id));
        const previous = state.value.items.filter(
          (item) => !pageIds.has(item.id) && item.read_at === null,
        );
        for (let offset = 0; offset < previous.length; offset += 100) {
          const ids = previous
            .slice(offset, offset + 100)
            .map((item) => item.id)
            .join(",");
          const response = await api<{
            items: { id: number; read_at: number | null }[];
          }>(`/notifications/read?ids=${ids}`);
          for (const item of response.items)
            readStates.set(item.id, item.read_at);
        }
      }
      if (state.value.generation !== generation || user.value?.id !== owner)
        return;
      if (!older && state.value.initialized && import.meta.client) {
        const fresh = page.items.filter(
          (item) => item.id > state.value.latestId && item.read_at === null,
        );
        for (const item of [...fresh].reverse()) {
          if (item.kind === "bet_result" && item.room_id && item.settlement)
            enqueueResult(item.room_id, item.settlement);
        }
        const alerts = fresh.filter(
          (item) =>
            !(
              item.kind === "bet_result" &&
              route.path === `/rooms/${item.room_id}` &&
              document.visibilityState === "visible"
            ),
        );
        state.value.toasts = [...state.value.toasts, ...alerts.reverse()].slice(
          -3,
        );
      }
      const gap =
        !older &&
        state.value.initialized &&
        page.items.length === 30 &&
        page.items.at(-1)!.id > state.value.latestId;
      const merged = new Map(
        (gap ? [] : state.value.items).map((item) => [item.id, item]),
      );
      for (const item of page.items) {
        const previousRead = merged.get(item.id)?.read_at;
        merged.set(
          item.id,
          previousRead && !item.read_at
            ? { ...item, read_at: previousRead }
            : item,
        );
      }
      state.value.items = [...merged.values()].sort((a, b) => b.id - a.id);
      for (const item of state.value.items)
        if (readStates.get(item.id)) item.read_at = readStates.get(item.id)!;
      if (state.value.readRevision === readRevision)
        state.value.unreadCount = page.unreadCount;
      if (!older)
        state.value.latestId = Math.max(state.value.latestId, page.latestId);
      if (older || !state.value.initialized || gap)
        state.value.nextCursor = page.nextCursor;
      state.value.initialized = true;
      state.value.error = "";
    } catch (error) {
      if (state.value.generation === generation)
        state.value.error = errorMessage(error);
    } finally {
      if (state.value.generation === generation) {
        if (older) state.value.loadingMore = false;
        else state.value.loading = false;
      }
    }
  }
  async function markRead(ids?: number[]) {
    const owner = state.value.owner;
    const generation = state.value.generation;
    const through = state.value.latestId;
    if (!owner) return;
    try {
      const response = await api<{ unreadCount: number }>(
        "/notifications/read",
        { method: "POST", body: ids ? { ids } : { all: true, through } },
      );
      if (state.value.generation !== generation || user.value?.id !== owner)
        return;
      const now = Date.now();
      state.value.readRevision++;
      for (const item of state.value.items)
        if (!item.read_at && (ids ? ids.includes(item.id) : item.id <= through))
          item.read_at = now;
      state.value.unreadCount = response.unreadCount;
      state.value.toasts = state.value.toasts.filter((item) =>
        ids ? !ids.includes(item.id) : item.id > through,
      );
      state.value.error = "";
    } catch (error) {
      if (state.value.generation === generation)
        state.value.error = errorMessage(error);
    }
  }
  const dismiss = (id: number) => {
    state.value.toasts = state.value.toasts.filter((item) => item.id !== id);
  };
  return { state, load, reset, markRead, dismiss };
}
