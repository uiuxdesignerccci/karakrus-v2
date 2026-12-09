import type { Room } from "#shared/types/game";

export function useRoomSounds(room: Ref<Room | null>) {
  const { play, stop } = useSound();
  const { user } = useAccount("player");
  let scope = "";
  let previous = 0;
  let tossScope = "";
  let timer: ReturnType<typeof setInterval> | undefined;

  function sample() {
    const current = room.value;
    const at = Date.now();
    const tossing =
      current?.game_mode === "algorithm" &&
      current.status === "closed" &&
      current.toss_started_at !== null &&
      current.toss_reveals_at !== null &&
      at >= current.toss_started_at &&
      at < current.toss_reveals_at &&
      user.value?.role === "player";
    if (tossing) {
      const key = `${current.id}:${current.round_number}:${current.toss_started_at}`;
      if (key !== tossScope) {
        stop("toss");
        tossScope = key;
      }
      play("toss", (at - current.toss_started_at!) / 1000);
    } else {
      stop("toss");
      tossScope = "";
    }
    if (
      !current ||
      current.status !== "betting" ||
      !current.closes_at ||
      user.value?.role !== "player"
    ) {
      stop("countdown");
      stop("bettingStart");
      scope = "";
      return;
    }
    const key = `${current.id}:${current.round_number}:${current.closes_at}`;
    if (key !== scope) stop("countdown");
    const remaining = (current.closes_at - at) / 1000;
    const seconds = Math.max(0, Math.ceil(remaining));
    if (remaining > 0 && remaining <= 3) play("countdown", 3 - remaining);
    else stop("countdown");
    if (key === scope && seconds > 3 && seconds === previous - 1) play("tick");
    scope = key;
    previous = seconds;
  }

  watch(
    () =>
      [room.value?.id, room.value?.round_number, room.value?.status] as const,
    ([id, round, status], [previousId, previousRound, previousStatus]) => {
      if (
        id === previousId &&
        status === "betting" &&
        (previousStatus !== "betting" || round !== previousRound) &&
        user.value?.role === "player"
      )
        play("bettingStart");
      if (
        id === previousId &&
        round === previousRound &&
        previousStatus === "betting" &&
        (status === "closed" || status === "settled") &&
        user.value?.role === "player"
      )
        play("close");
      sample();
    },
  );
  onMounted(() => {
    sample();
    timer = setInterval(sample, 100);
  });
  onBeforeUnmount(() => {
    clearInterval(timer);
    stop("toss");
    stop("countdown");
    stop("bettingStart");
  });
}
