import type { Permission } from "../utils/permissions";
import type { DetectionMode } from "./detection";
export type Portal = "player" | "admin";
export interface StaffRole {
  id: number;
  name: string;
  permissions: Permission[];
}
export interface StaffUser extends User {
  active: boolean;
  isSuperAdmin: boolean;
  staffRole: { id: number; name: string } | null;
  permissions: Permission[];
  roomIds: number[];
}
export type Side = "kara" | "krus";
export type CoinFaces = [Side, Side, Side];
export type GameMode = "live" | "algorithm";
export type RoomStatus =
  "waiting" | "betting" | "waiting_players" | "closed" | "settled" | "break";
export type StreamProvider = "off" | "srs";
export interface StreamSettings {
  stream_provider: StreamProvider;
  srs_whep_url: string;
}
export type StreamInput = StreamSettings;
export interface StaffStreamSettings {
  staff_stream_provider: "off" | "srs";
  staff_srs_whep_url: string;
}
export interface User {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  role: Portal;
  balance: number;
  active?: boolean;
  isSuperAdmin?: boolean;
  staffRole?: { id: number; name: string } | null;
  permissions?: Permission[];
  roomIds?: number[];
}
export interface Round {
  round_number: number;
  result: Side;
  pool: number;
  fee: number;
  coin_faces: CoinFaces | null;
}
export interface RoomSettings extends StreamSettings, StaffStreamSettings {
  name: string;
  subtitle: string;
  duration: number;
  min_bet: number;
  max_bet: number;
  visibility: "public" | "vip";
  game_mode: GameMode;
  auto_toss_delay: number;
  min_players: number;
}
export interface Room extends RoomSettings {
  coin_detection_mode: DetectionMode;
  auto_toss: boolean;
  toss_started_at: number | null;
  toss_reveals_at: number | null;
  next_round_at: number | null;
  /** Locked animation targets, available only after betting has closed. */
  coin_faces: CoinFaces | null;
  locked?: false;
  access?: "accepted" | "revoking";
  id: number;
  status: RoomStatus;
  final: number;
  round_number: number;
  closes_at: number | null;
  result: Side | null;
  pool_kara: number;
  pool_krus: number;
  players: number;
  /** Distinct eligible viewers plus bettors in this round, including departed bettors. */
  joined_players: number;
  players_needed: number;
  history: Round[];
}
export interface Bet {
  id: number;
  user_id: number;
  room_id: number;
  round_number: number;
  side: Side;
  amount: number;
  payout: number;
  settled: number;
  created: number;
}
export interface ActiveSession {
  id: string;
  device: string | null;
  created: number | null;
  last_seen: number | null;
  expires: number;
  current: boolean;
  location: string | null;
}
export type SessionEndReason =
  | "logout"
  | "replaced"
  | "revoked"
  | "password_changed"
  | "password_reset"
  | "deactivated"
  | "expired";
export interface SessionHistoryEntry extends ActiveSession {
  history_id: number;
  active: boolean;
  user_id: number;
  name: string;
  email: string;
  role: Portal;
  ended: number | null;
  end_reason: SessionEndReason | null;
}
export interface SessionAccountOption {
  id: number;
  label: string;
}
export interface SessionHistoryPage {
  history: SessionHistoryEntry[];
  nextCursor: number | null;
}
export interface LoginConflict {
  sessionConflict: ActiveSession;
}
export type LoginResult = { user: User } | { needsPasswordChange: true };
export interface ManagedPlayer {
  id: number;
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  balance: number;
  verified: boolean;
  active: boolean;
  signedIn: boolean;
}
export interface PlayerMetrics {
  total: number;
  active: number;
  blocked: number;
  signedIn: number;
}
export interface PlayerDirectory {
  players: ManagedPlayer[];
  total: number;
  page: number;
  metrics: PlayerMetrics;
}
export interface PlayerActivity {
  source: number;
  source_id: number;
  created: number;
  kind: "gameplay" | "session" | "account";
  action: string;
  room_name: string | null;
  round_number: number | null;
  side: Side | null;
  amount: number | null;
  payout: number | null;
  result: Side | null;
  actor: string | null;
  device: string | null;
  end_reason: SessionEndReason | null;
}
export interface PlayerActivityPage {
  activities: PlayerActivity[];
  nextCursor: string | null;
}
export interface Audit {
  id: number;
  admin_id: number | null;
  room_id: number | null;
  action: string;
  created: number;
  name: string;
  room_name: string | null;
  outcome: "success" | "failure" | "unknown";
  actor_name: string | null;
  actor_kind: "staff" | "detector" | "system" | "unauthenticated" | "unknown";
  target: string | null;
  status: number | null;
  reason: string | null;
}
export interface AuditPage {
  audit: Audit[];
  nextCursor: number | null;
  page: number;
  pageSize: number;
  total: number;
  rooms: { id: number; name: string }[];
}
export interface Dashboard {
  users: number;
  rounds: number;
  fees: number;
}
export interface Config {
  demo: boolean;
  emailConfigured: boolean;
  announcement: string;
}
export interface Settings {
  announcement: string;
  emailConfigured: boolean;
  startingBalance: number;
}
export interface RoomInput extends Pick<
  RoomSettings,
  "name" | "subtitle" | "duration" | "min_bet" | "max_bet"
> {
  visibility?: RoomSettings["visibility"];
  game_mode?: GameMode;
  auto_toss_delay?: number;
  min_players?: number;
}
export interface RegistrationInput {
  firstName: string;
  lastName: string;
  birthdate: string;
  email: string;
  password: string;
}
export interface ApiError {
  error: string;
  needsVerification?: boolean;
  sessionConflict?: ActiveSession;
}

export interface LockedRoom {
  id: number;
  name: string;
  subtitle: string;
  visibility: "vip";
  locked: true;
}
export type LobbyRoom = Room | LockedRoom;
export type InvitationStatus =
  "pending" | "accepted" | "declined" | "revoking" | "revoked";
export interface Invitation {
  room_id: number;
  user_id: number;
  status: InvitationStatus;
  revoke_round: number | null;
  name: string;
  room_name: string;
}
export const CHAT_REACTIONS = ["👍", "❤️", "😂", "🎉", "🔥", "😮"] as const;
export type ReactionEmoji = (typeof CHAT_REACTIONS)[number];
export interface ChatReaction {
  emoji: ReactionEmoji;
  count: number;
  reacted: boolean;
}
export interface ChatMessage {
  id: number;
  user_id: number;
  name: string;
  role: Portal;
  text: string;
  created: number;
  reactions: ChatReaction[];
}
export interface RoomMute {
  user_id: number;
  name: string;
}
export interface ChatState {
  messages: ChatMessage[];
  muted: boolean;
  mutes: RoomMute[];
}
export interface SettlementSummary {
  round_number: number;
  amount: number;
  payout: number;
  result: Side;
  outcome: "win" | "loss" | "refund";
}
