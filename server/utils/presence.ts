import type { H3Event } from "h3";
import type { RoomRecord } from "../types/records";
import { all, get, getForUpdate, run, transaction } from "./db";
import { getRoomId, requireRoomAccess } from "./access";
import { readJson } from "./api";
import { digest } from "./security";
import { fail } from "./errors";
import { broadcast } from "./events";

export async function joinedPlayers(room: RoomRecord) {
  // Accepted bets keep their player in this round even after presence or access ends.
  return (await get<{ n: number }>(
    `SELECT COUNT(*) n FROM (
     SELECT p.user_id FROM room_presence p
     JOIN users u ON u.id=p.user_id AND u.role='player' AND u.active=1
     JOIN sessions s ON s.id=p.session_id AND s.user_id=p.user_id AND s.expires>?
     WHERE p.room_id=? AND p.expires>? AND (?='public' OR EXISTS(
       SELECT 1 FROM room_invitations i WHERE i.room_id=p.room_id AND i.user_id=p.user_id
       AND (i.status='accepted' OR (i.status='revoking' AND i.revoke_round=? AND EXISTS(
         SELECT 1 FROM bets b WHERE b.room_id=p.room_id AND b.user_id=p.user_id AND b.round_number=? AND b.settled=0
       )))
     ))
     UNION SELECT user_id FROM bets WHERE room_id=? AND round_number=?
     ) counted_players`,
    Date.now(),
    room.id,
    Date.now(),
    room.visibility,
    room.round_number,
    room.round_number,
    room.id,
    room.round_number,
  ))!.n;
}

export async function updatePresence(event: H3Event, leaving = false) {
  if (event.context.user!.role !== "player")
    fail("Only players join a room.", 403);
  const { client_id } = await readJson<{ client_id: string }>(event);
  if (
    typeof client_id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      client_id,
    )
  )
    fail("Choose a valid presence client ID.");
  const changed = await transaction(async () => {
    const room = await getForUpdate<RoomRecord>(
      "SELECT * FROM rooms WHERE id=?",
      getRoomId(event),
    );
    if (!room) fail("Room not found.", 404);
    await requireRoomAccess(room, event.context.user);
    const session = await get<{ id: string }>(
      "SELECT s.id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.user_id=? AND s.expires>? AND u.active=1",
      digest(event.context.sessionToken!),
      event.context.user!.id,
      Date.now(),
    );
    if (!session) fail("Please sign in to continue.", 401);
    const before = await joinedPlayers(room);
    if (leaving) {
      await run(
        "DELETE FROM room_presence WHERE room_id=? AND user_id=? AND client_id=? AND session_id=?",
        room.id,
        event.context.user!.id,
        client_id,
        session.id,
      );
    } else {
      await run(
        `INSERT INTO room_presence(room_id,user_id,client_id,session_id,expires) VALUES(?,?,?,?,?)
        ON CONFLICT(room_id,user_id,client_id) DO UPDATE SET session_id=excluded.session_id,expires=excluded.expires`,
        room.id,
        event.context.user!.id,
        client_id,
        session.id,
        Date.now() + 30000,
      );
    }
    return before !== (await joinedPlayers(room));
  });
  if (changed) broadcast();
  return { ok: true };
}

export async function expirePresence() {
  const expired = await all<{ room_id: number }>(
    "SELECT DISTINCT room_id FROM room_presence WHERE expires<=?",
    Date.now(),
  );
  if (!expired.length) return;
  await run("DELETE FROM room_presence WHERE expires<=?", Date.now());
  broadcast();
}
