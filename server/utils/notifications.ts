import { randomUUID } from "node:crypto";
import type { H3Event } from "h3";
import type { NotificationKind } from "../../shared/types/notifications";
import type { SettlementSummary } from "../../shared/types/game";
import type { RoomRecord, UserRecord } from "../types/records";
import { all, get, run } from "./db";
import { fail } from "./errors";
import { roomAccess } from "./access";
import { pushConfiguration } from "./pushTransport";

export function notificationPlayer(event: H3Event) {
  if (!event.context.user) fail("Please sign in to continue.", 401);
  if (event.context.user.role !== "player")
    fail("Player access required.", 403);
  return event.context.user;
}

interface NotificationInput {
  kind: NotificationKind;
  title: string;
  body: string;
  room_id?: number;
  round_number?: number;
  settlement?: SettlementSummary;
  event_key?: string;
}

/** Call inside the source event's transaction so alerts and changes commit together. */
export async function notifyPlayers(
  userIds: number[],
  input: NotificationInput,
) {
  const key = input.event_key ?? randomUUID();
  const now = Date.now();
  for (const userId of [...new Set(userIds)].sort((a, b) => a - b)) {
    const row = await get<{ id: number }>(
      `INSERT INTO player_notifications(user_id,event_key,kind,title,body,room_id,round_number,settlement,created)
       SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM users WHERE id=? AND role='player' AND verified=1)
       ON CONFLICT(user_id,event_key) DO NOTHING RETURNING id`,
      userId,
      key,
      input.kind,
      input.title,
      input.body,
      input.room_id ?? null,
      input.round_number ?? null,
      input.settlement ? JSON.stringify(input.settlement) : null,
      now,
      userId,
    );
    if (row && pushConfiguration())
      await run(
        `INSERT INTO push_deliveries(notification_id,subscription_id,next_attempt)
         SELECT ?,p.id,? FROM push_subscriptions p JOIN sessions s ON s.id=p.session_id
         WHERE p.user_id=? AND s.user_id=p.user_id AND s.expires>?`,
        row.id,
        now,
        userId,
        now,
      );
  }
}

export async function notifyFinalRound(room: RoomRecord) {
  const candidates = await all<{ user_id: number }>(
    `SELECT p.user_id FROM room_presence p JOIN sessions s ON s.id=p.session_id AND s.user_id=p.user_id
     WHERE p.room_id=? AND p.expires>? AND s.expires>?
     UNION SELECT user_id FROM bets WHERE room_id=? AND settled=0`,
    room.id,
    Date.now(),
    Date.now(),
    room.id,
  );
  const recipients: number[] = [];
  for (const { user_id } of candidates) {
    const user = await get<UserRecord>(
      "SELECT * FROM users WHERE id=?",
      user_id,
    );
    if (
      user?.role === "player" &&
      user.active === 1 &&
      (await roomAccess(room, user))
    )
      recipients.push(user_id);
  }
  await notifyPlayers(recipients, {
    kind: "final_round",
    title: "Final round",
    body: `${room.name} is playing its final round (#${room.round_number}).`,
    room_id: room.id,
    round_number: room.round_number,
    event_key: `final:${room.id}:${room.round_number}`,
  });
}

export const notificationCoins = (amount: number) =>
  (amount / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
