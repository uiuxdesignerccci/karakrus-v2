import type { SettlementSummary } from "./game";

export type NotificationKind =
  | "invitation"
  | "room_created"
  | "final_round"
  | "bet_result"
  | "access_changed"
  | "coins_received"
  | "room_ended";
export interface PlayerNotification {
  id: number;
  kind: NotificationKind;
  title: string;
  body: string;
  room_id: number | null;
  round_number: number | null;
  created: number;
  read_at: number | null;
  destination: string;
  settlement: SettlementSummary | null;
}
export interface NotificationPage {
  items: PlayerNotification[];
  unreadCount: number;
  nextCursor: number | null;
  latestId: number;
}
export interface PushConfig {
  enabled: boolean;
  publicKey: string | null;
}
