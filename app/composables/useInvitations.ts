import type { Invitation } from "#shared/types/game";
export function useInvitations() {
  const { user } = useAccount("player");
  const api = useApi();
  const result = useAsyncData("player-invitations", async () =>
    user.value
      ? (await api<{ invitations: Invitation[] }>("/invitations")).invitations
      : [],
  );
  watch(
    () => user.value?.id,
    () => {
      result.clear();
      void result.refresh();
    },
  );
  useLive(() => result.refresh());
  return result;
}
