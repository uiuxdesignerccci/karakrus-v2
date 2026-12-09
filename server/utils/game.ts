import type { UserRecord, RoomRecord, RoundRecord } from "../types/records";
import type { CoinFaces, RoomInput } from "../../shared/types/game";
import { get, all, run, getForUpdate, transaction } from "./db";
import { broadcast } from "./events";
import { fail } from "./errors";
import { can } from "../../shared/utils/permissions";
import { tossCoins, coinWinner, TOSS_DURATION } from "./coinToss";
import { settleRoom } from "./settlement";
import { writeAudit } from "./audit";
import { joinedPlayers } from "./presence";
import { notifyFinalRound } from "./notifications";

/** Caller holds the room lock inside a transaction. */
export async function startRound(room: RoomRecord, final = false) {
  await run(
    "UPDATE rooms SET status='betting',final=?,round_number=round_number+1,closes_at=?,result=NULL,pool_kara=0,pool_krus=0,coin_faces=NULL,toss_started_at=NULL,toss_reveals_at=NULL,next_round_at=NULL WHERE id=?",
    final ? 1 : 0,
    Date.now() + room.duration * 1000,
    room.id,
  );
  if (final) await notifyFinalRound({ ...room, final: 1, round_number: room.round_number + 1 });
}

export async function closeExpired() {
  const expired = await all<{ id: number }>(
    "SELECT id FROM rooms WHERE (status='betting' AND closes_at<=?) OR status='waiting_players'",
    Date.now(),
  );
  for (const { id } of expired) {
    const changed = await transaction(async () => {
      const room = await getForUpdate<RoomRecord>(
        "SELECT * FROM rooms WHERE id=?",
        id,
      );
      if (
        !room ||
        !(
          room.status === "waiting_players" ||
          (room.status === "betting" && (room.closes_at || 0) <= Date.now())
        )
      )
        return false;
      const count = await joinedPlayers(room);
      if (count < room.min_players) {
        if (room.status === "waiting_players") return false;
        await run(
          "UPDATE rooms SET status='waiting_players',closes_at=NULL WHERE id=?",
          id,
        );
      } else if (room.status === "waiting_players") {
        // Resume this betting round; startRound would discard existing bets and pools.
        await run(
          "UPDATE rooms SET status='betting',closes_at=? WHERE id=?",
          Date.now() + room.duration * 1000,
          id,
        );
      } else if (room.game_mode === "algorithm") {
        const now = Date.now();
        await run(
          "UPDATE rooms SET status='closed',coin_faces=?,toss_started_at=?,toss_reveals_at=? WHERE id=?",
          JSON.stringify(tossCoins()),
          now,
          now + TOSS_DURATION,
          id,
        );
      } else {
        await run("UPDATE rooms SET status='closed' WHERE id=?", id);
      }
      return true;
    });
    if (changed) broadcast();
  }
}

export async function advanceAlgorithmRooms() {
  const due = await all<{ id: number }>(
    "SELECT id FROM rooms WHERE game_mode='algorithm' AND ((status='closed' AND toss_reveals_at<=?) OR (status='settled' AND auto_toss=1 AND final=0 AND next_round_at<=?))",
    Date.now(),
    Date.now(),
  );
  for (const { id } of due) {
    const changed = await transaction(async () => {
      const room = await getForUpdate<RoomRecord>(
        "SELECT * FROM rooms WHERE id=?",
        id,
      );
      if (!room) return false;
      if (
        room.status === "closed" &&
        room.toss_reveals_at !== null &&
        room.toss_reveals_at <= Date.now()
      ) {
        const coins = JSON.parse(room.coin_faces!) as CoinFaces;
        await settleRoom(room, coinWinner(coins), null, "algorithm");
        await run(
          "UPDATE rooms SET next_round_at=? WHERE id=?",
          room.auto_toss && !room.final
            ? Date.now() + room.auto_toss_delay * 1000
            : null,
          id,
        );
      } else if (
        room.status === "settled" &&
        room.auto_toss &&
        !room.final &&
        room.next_round_at !== null &&
        room.next_round_at <= Date.now()
      ) {
        await startRound(room);
        await writeAudit(null, id, "Started automatic round");
      } else return false;
      return true;
    });
    if (changed) broadcast();
  }
}
export async function roomData(room: RoomRecord, user?: UserRecord) {
  const {
    stream_url: _video,
    youtube_video_id: _youtube,
    coin_detection_roi: _detectionRoi,
    coin_faces: hiddenCoins,
    auto_toss: autoToss,
    ...publicRoom
  } = room;
  if (user?.role === "admin" && !can(user, "staff_streams.view")) {
    publicRoom.staff_stream_provider = "off";
    publicRoom.staff_srs_whep_url = "";
  }
  const players = (await get<{
    n: number;
  }>(
    "SELECT COUNT(DISTINCT user_id) AS n FROM bets WHERE room_id=? AND round_number=?",
    room.id,
    room.round_number,
  ))!.n;
  const joined = await joinedPlayers(room);
  return {
    ...publicRoom,
    joined_players: joined,
    players_needed: Math.max(0, room.min_players - joined),
    auto_toss: Boolean(autoToss),
    coin_faces:
      (room.status === "settled" ||
        (room.game_mode === "algorithm" && room.status === "closed")) &&
      hiddenCoins
        ? (JSON.parse(hiddenCoins) as CoinFaces)
        : null,
    players,
    history: (
      await all<RoundRecord>(
        "SELECT result, round_number, pool, fee, coin_faces FROM rounds WHERE room_id=? ORDER BY id DESC LIMIT 12",
        room.id,
      )
    ).map((round) => ({
      ...round,
      coin_faces: round.coin_faces
        ? (JSON.parse(round.coin_faces) as CoinFaces)
        : null,
    })),
  };
}
export function validateRoom(body: RoomInput) {
  const {
    name,
    subtitle = "",
    duration,
    min_bet,
    max_bet,
    visibility = "public",
    game_mode = "live",
    auto_toss_delay = 30,
    min_players = 2,
  } = body;
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 60 ||
    typeof subtitle !== "string" ||
    subtitle.length > 160
  )
    fail("Enter a room name (up to 60 characters) and a short description.");
  if (!Number.isInteger(duration) || duration < 5 || duration > 300)
    fail("Countdown must be between 5 and 300 seconds.");
  if (
    !Number.isSafeInteger(min_bet) ||
    !Number.isSafeInteger(max_bet) ||
    min_bet < 100 ||
    max_bet < min_bet ||
    max_bet > 100000000
  )
    fail("Enter valid bet limits, starting at 1 coin.");
  if (!["public", "vip"].includes(visibility))
    fail("Choose public or VIP visibility.");
  if (!["live", "algorithm"].includes(game_mode))
    fail("Choose live toss or virtual toss.");
  if (
    !Number.isInteger(auto_toss_delay) ||
    auto_toss_delay < 5 ||
    auto_toss_delay > 300
  )
    fail("Auto toss pause must be between 5 and 300 seconds.");
  validateMinPlayers(min_players);
  return [
    name.trim(),
    subtitle.trim(),
    duration,
    min_bet,
    max_bet,
    visibility,
    game_mode,
    auto_toss_delay,
    min_players,
  ] as const;
}

export function validateMinPlayers(value: unknown) {
  if (!Number.isInteger(value) || Number(value) < 1 || Number(value) > 1000)
    fail("Minimum players must be a whole number from 1 to 1,000.");
}
