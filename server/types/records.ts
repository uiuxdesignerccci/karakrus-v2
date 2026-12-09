import type { User, Room, Side } from "../../shared/types/game";
import type { Permission } from "../../shared/utils/permissions";
export interface UserRecord {
  id: number;
  // Legacy storage only; never an authentication identifier or public label.
  username: string;
  password: string;
  first_name: string;
  last_name: string;
  birthdate: string;
  email: string;
  verified: number;
  role: User["role"];
  balance: number;
  active: number;
  is_super_admin: number;
  staff_role_id: number | null;
  isSuperAdmin?: boolean;
  permissions?: Permission[];
  roomIds?: number[];
  staffRole?: { id: number; name: string } | null;
}
export type RoomRecord = Omit<
  Room,
  | "players"
  | "joined_players"
  | "players_needed"
  | "history"
  | "locked"
  | "access"
  | "coin_faces"
  | "auto_toss"
> & {
  coin_faces: string | null;
  auto_toss: number;
  stream_url: string;
  youtube_video_id: string;
  coin_detection_roi: string;
};
export interface OtpRecord {
  purpose: "verify" | "login";
  user_id: number;
  code: string;
  expires: number;
  attempts: number;
  sent: number;
}
export interface RoundRecord {
  id: number;
  room_id: number;
  round_number: number;
  result: Side;
  pool: number;
  fee: number;
  created: number;
  coin_faces: string | null;
}
declare module "h3" {
  interface H3EventContext {
    user?: UserRecord;
    sessionName: "kk_admin_session" | "kk_session";
    sessionToken?: string;
    auditActor?: number;
    auditTarget?: string;
    auditOperation?: string;
  }
}
