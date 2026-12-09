import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startTestServer } from "../helpers/server.ts";

test("streaming migration, validation, active-round switching, privacy and persistence", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kara-stream-test-"));
  const legacy = new DatabaseSync(join(dir, "game.sqlite"));
  legacy.exec(`CREATE TABLE rooms(id INTEGER PRIMARY KEY, name TEXT NOT NULL, subtitle TEXT NOT NULL, duration INTEGER NOT NULL, min_bet INTEGER NOT NULL, max_bet INTEGER NOT NULL, stream_url TEXT DEFAULT '', status TEXT DEFAULT 'waiting', final INTEGER DEFAULT 0, round_number INTEGER DEFAULT 0, closes_at INTEGER, result TEXT, pool_kara INTEGER DEFAULT 0, pool_krus INTEGER DEFAULT 0);
    INSERT INTO rooms(id,name,subtitle,duration,min_bet,max_bet,stream_url) VALUES(1,'Legacy room','',300,100,10000,'https://example.com/old.mp4');
    INSERT INTO rooms(id,name,subtitle,duration,min_bet,max_bet) VALUES(2,'Empty room','',300,100,10000);`);
  legacy.close();
  let server = await startTestServer(dir);
  async function call(
    path: string,
    cookie = "",
    body?: unknown,
    method = body === undefined ? "GET" : "POST",
  ) {
    const response = await fetch(server.url + "/api" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-KK-Portal": cookie.startsWith("kk_admin_session")
          ? "admin"
          : "player",
        cookie,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return {
      status: response.status,
      data: await response.json(),
      cookie: response.headers.get("set-cookie")?.split(";")[0] || "",
    };
  }
  let admin = "";
  const config = {
    stream_provider: "srs",
    srs_whep_url:
      "https://stream.example.com/rtc/v1/whep/?app=live&stream=room1_live",
  };
  const save = (extra = {}, cookie = admin) =>
    call("/admin/rooms/1/stream", cookie, { ...config, ...extra }, "PUT");
  const staffConfig = {
    staff_stream_provider: "srs",
    staff_srs_whep_url:
      "https://stream.example.com/rtc/v1/whep/?app=live&stream=room1_staff_live",
  };
  const saveStaff = (extra = {}, cookie = admin) =>
    call(
      "/admin/rooms/1/staff-stream",
      cookie,
      { ...staffConfig, ...extra },
      "PUT",
    );
  try {
    admin = (
      await call("/login", "kk_admin_session=", {
        email: "admin@local.invalid",
        password: "MidnightAdmin123!",
      })
    ).cookie;
    const player = (
      await call("/login", "", {
        email: "player@local.invalid",
        password: "MidnightPlayer123!",
      })
    ).cookie;
    let room = (await call("/rooms/1", admin)).data.room;
    assert.equal(room.stream_provider, "off");
    assert.equal("stream_url" in room, false);
    assert.equal(room.staff_stream_provider, "off");
    assert.equal(room.staff_srs_whep_url, "");
    assert.equal(
      (await call("/rooms/2", admin)).data.room.stream_provider,
      "off",
    );
    assert.equal((await save({}, player)).status, 403);
    assert.equal((await save({}, "")).status, 401);
    assert.equal((await saveStaff({}, player)).status, 403);
    assert.equal((await saveStaff({}, "")).status, 401);
    for (const invalid of [
      { staff_stream_provider: "youtube" },
      { staff_stream_provider: "legacy" },
      { staff_stream_provider: "unknown" },
      { staff_stream_provider: null },
      { staff_srs_whep_url: "" },
      { staff_srs_whep_url: null },
      { staff_srs_whep_url: "http://stream.example.com/whep" },
      { staff_srs_whep_url: "javascript:alert(1)" },
      { staff_srs_whep_url: "https://user:password@stream.example.com/whep" },
      { staff_srs_whep_url: "https://stream.example.com/whep#fragment" },
      { staff_srs_whep_url: "x".repeat(2049) },
    ])
      assert.equal(
        (await saveStaff(invalid)).status,
        400,
        JSON.stringify(invalid),
      );
    assert.equal(
      (await call("/admin/rooms/999/staff-stream", admin, staffConfig, "PUT"))
        .status,
      404,
    );
    assert.equal((await saveStaff()).status, 200);
    room = (await call("/rooms/1", player)).data.room;
    assert.equal(room.staff_stream_provider, "srs");
    assert.equal(room.staff_srs_whep_url, staffConfig.staff_srs_whep_url);
    assert.equal("stream_url" in room, false);
    for (const invalid of [
      { stream_provider: "unknown" },
      { stream_provider: "youtube" },
      { stream_provider: "legacy" },
      { stream_provider: null },
      { srs_whep_url: "" },
      { srs_whep_url: null },
      { srs_whep_url: "http://stream.example.com/whep" },
      { srs_whep_url: "https://user:password@stream.example.com/whep" },
      { srs_whep_url: "https://stream.example.com/whep#fragment" },
      { srs_whep_url: "javascript:alert(1)" },
      { srs_whep_url: "x".repeat(2049) },
    ])
      assert.equal((await save(invalid)).status, 400, JSON.stringify(invalid));
    assert.equal(
      (await call("/admin/rooms/999/stream", admin, config, "PUT")).status,
      404,
    );
    assert.equal((await save()).status, 200);
    room = (await call("/rooms/1", admin)).data.room;
    assert.equal("youtube_video_id" in room, false);
    assert.equal(room.stream_provider, "srs");
    // Ordinary settings preserve independently saved streaming fields.
    const ordinary = {
      name: room.name,
      subtitle: room.subtitle,
      duration: room.duration,
      min_bet: room.min_bet,
      max_bet: room.max_bet,
      visibility: "public",
    };
    assert.equal(
      (
        await call(
          "/admin/rooms/1",
          admin,
          { ...ordinary, stream_url: "https://stale.example.com/old.mp4" },
          "PUT",
        )
      ).status,
      200,
    );
    assert.equal(
      (await call("/rooms/1", admin)).data.room.srs_whep_url,
      config.srs_whep_url,
    );
    assert.equal(
      (await call("/rooms/1", admin)).data.room.staff_srs_whep_url,
      staffConfig.staff_srs_whep_url,
    );
    await call("/admin/rooms/1/action", admin, { action: "start" });
    assert.equal(
      (await call("/admin/rooms/1", admin, ordinary, "PUT")).status,
      400,
    );
    assert.equal(
      (await save({ srs_whep_url: config.srs_whep_url + "2" })).status,
      200,
    );
    assert.equal(
      (await call("/rooms/1", player)).data.room.srs_whep_url,
      config.srs_whep_url + "2",
    );
    assert.equal((await save()).status, 200);
    assert.equal((await save({ stream_provider: "off" })).status, 200);
    // Staff settings remain editable during an active round and do not affect the coin feed.
    assert.equal(
      (await saveStaff({ staff_stream_provider: "off" })).status,
      200,
    );
    room = (await call("/rooms/1", player)).data.room;
    assert.equal(room.staff_stream_provider, "off");
    assert.equal(room.staff_srs_whep_url, staffConfig.staff_srs_whep_url);
    assert.equal(room.stream_provider, "off");
    assert.equal((await saveStaff()).status, 200);
    room = (await call("/rooms/1", admin)).data.room;
    assert.equal(room.srs_whep_url, config.srs_whep_url);
    assert.equal("stream_url" in room, false);
    assert.equal("youtube_video_id" in room, false);
    const db = new DatabaseSync(join(dir, "game.sqlite"));
    db.exec(
      "UPDATE rooms SET visibility='vip',status='waiting',closes_at=NULL WHERE id=1",
    );
    const locked = (await call("/rooms", player)).data.rooms.find(
      (item: { id: number }) => item.id === 1,
    );
    assert.equal(locked.locked, true);
    for (const key of [
      "stream_url",
      "youtube_video_id",
      "srs_whep_url",
      "stream_provider",
      "staff_stream_provider",
      "staff_srs_whep_url",
    ])
      assert.equal(key in locked, false);
    assert.equal((await call("/rooms/1", player)).status, 403);
    assert.ok(
      (db
        .prepare(
          "SELECT COUNT(*) AS n FROM audit WHERE room_id=1 AND action LIKE 'Updated streaming%'",
        )
        .get()!.n as number) >= 3,
    );
    assert.equal(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM audit WHERE room_id=1 AND action LIKE 'Updated staff streaming%'",
        )
        .get()!.n,
      3,
    );
    db.close();
    await server.stop(false);
    server = await startTestServer(dir);
    // The retained session remains valid after restart.
    room = (await call("/rooms/1", admin)).data.room;
    assert.equal(room.stream_provider, "off");
    assert.equal("stream_url" in room, false);
    assert.equal(room.staff_stream_provider, "srs");
    assert.equal(room.staff_srs_whep_url, staffConfig.staff_srs_whep_url);
    const created = await call("/admin/rooms", admin, {
      name: "New staff room",
      subtitle: "",
      duration: 30,
      min_bet: 100,
      max_bet: 1000,
      stream_url: "https://example.com/old.mp4",
    });
    assert.equal(created.status, 201);
    const newRoom = (await call(`/rooms/${created.data.id}`, admin)).data.room;
    assert.equal(newRoom.stream_provider, "off");
    assert.equal("stream_url" in newRoom, false);
    assert.equal("youtube_video_id" in newRoom, false);
    assert.equal(newRoom.staff_stream_provider, "off");
    assert.equal(newRoom.staff_srs_whep_url, "");
  } finally {
    await server.stop();
  }
});
