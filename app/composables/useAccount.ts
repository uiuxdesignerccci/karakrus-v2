import type { Portal, User } from "#shared/types/game";
export function useAccount(portal: Portal = "player") {
  const api = useApi(portal);
  const user = useState<User | null>("account:" + portal, () => null);
  const ready = useState("account-ready:" + portal, () => false);
  async function refresh() {
    try {
      user.value = (await api<{ user: User | null }>("/me")).user;
    } finally {
      ready.value = true;
    }
  }
  async function logout() {
    await api("/logout", { method: "POST" });
    user.value = null;
    await navigateTo(portal === "admin" ? "/admin/login" : "/");
  }
  return { user, ready, refresh, logout };
}
