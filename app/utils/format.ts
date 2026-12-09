import type { Room, RoomStatus, Side } from "#shared/types/game";

export const FEE_RATE = 0.05;

/** Hundredths of a coin → display string, e.g. 100000 → "1,000". */
export const formatCredits = credits;

export function statusLabel(status: RoomStatus, final?: number | boolean) {
  return {
    waiting: "Waiting for host",
    betting: "Betting open",
    waiting_players: "Waiting for players",
    closed: "Toss in progress",
    settled: final ? "Room ended" : "Round complete",
    break: "On a break",
  }[status];
}

export const SIDE_LABEL: Record<Side, string> = {
  kara: "Kara",
  krus: "Krus",
};

/**
 * Estimated return for a new bet on `side`:
 * (bet / winning-side pool) × (total pool × 0.95), pools including the new bet.
 */
export function estimateReturn(
  room: Pick<Room, "pool_kara" | "pool_krus">,
  side: Side,
  bet: number,
  existing = 0,
): number {
  const sidePool = (side === "kara" ? room.pool_kara : room.pool_krus) + bet;
  const total = room.pool_kara + room.pool_krus + bet;
  const mine = existing + bet;
  if (sidePool <= 0) return 0;
  return (mine / sidePool) * total * (1 - FEE_RATE);
}

/** Where to go after signing in: an internal path from `?redirect=`, else the lobby. */
export function safeRedirect(target: unknown, fallback = "/lobby"): string {
  return typeof target === "string" &&
    target.startsWith("/") &&
    !target.startsWith("//") &&
    !target.startsWith("/\\")
    ? target
    : fallback;
}
