import type { SettlementSummary } from "#shared/types/game";

interface ResultEffect {
  key: string;
  roomId: number;
  roomLabel: string;
  summary: SettlementSummary;
  soundHandled: boolean;
}

export function useResultEffects() {
  const { user } = useAccount("player");
  const state = useState("player-result-effects", () => ({
    owner: null as number | null,
    queue: [] as ResultEffect[],
    seen: {} as Record<string, true>,
  }));
  function syncOwner() {
    const owner = user.value?.role === "player" ? user.value.id : null;
    if (state.value.owner !== owner)
      state.value = { owner, queue: [], seen: {} };
  }
  function enqueue(
    roomId: number,
    summary: SettlementSummary,
    roomLabel = `Room #${roomId}`,
  ) {
    if (import.meta.server) return;
    syncOwner();
    if (state.value.owner === null) return;
    const key = `${state.value.owner}:${roomId}:${summary.round_number}`;
    if (state.value.seen[key]) {
      const queued = state.value.queue.find((entry) => entry.key === key);
      if (queued && roomLabel !== `Room #${roomId}`)
        queued.roomLabel = roomLabel;
      return;
    }
    state.value.seen[key] = true;
    state.value.queue.push({
      key,
      roomId,
      roomLabel,
      summary: { ...summary },
      soundHandled: false,
    });
  }
  function dismiss(key: string) {
    if (state.value.queue[0]?.key === key) state.value.queue.shift();
  }
  function clear() {
    state.value = { owner: null, queue: [], seen: {} };
  }
  return { state, syncOwner, enqueue, dismiss, clear };
}
