import { seedJoinedPlayers } from "../helpers/presence.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { startTestServer } from "../helpers/server.ts";

const token = "test-coin-detector-token-with-32-characters";
const evidence = {
  winner: "kara",
  model: "a".repeat(64),
  coins: [
    { side: "kara", confidence: 0.99, box: [0.05, 0.2, 0.25, 0.4] },
    { side: "krus", confidence: 0.99, box: [0.35, 0.2, 0.55, 0.4] },
    { side: "kara", confidence: 0.99, box: [0.65, 0.2, 0.85, 0.4] },
  ],
};

test("public room detection mode drives the player result label without exposing private configuration", async (t) => {
  const instance = await startTestServer();
  const db = new DatabaseSync(join(instance.dataDir, "game.sqlite"));
  t.after(async () => {
    await instance.stop(false);
    db.close();
    await instance.stop();
  });
  const login = await fetch(instance.url + "/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-KK-Portal": "player" },
    body: JSON.stringify({
      email: "player@local.invalid",
      password: "MidnightPlayer123!",
    }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  for (const mode of ["off", "staff", "automatic"]) {
    db.prepare("UPDATE rooms SET coin_detection_mode=? WHERE id=1").run(mode);
    for (const auth of ["", cookie]) {
      for (const path of ["/api/rooms", "/api/rooms/1"]) {
        const response = await fetch(instance.url + path, {
          headers: { cookie: auth, "X-KK-Portal": "player" },
        });
        assert.equal(response.status, 200);
        const data = await response.json();
        const room =
          data.room ?? data.rooms.find((room: { id: number }) => room.id === 1);
        assert.equal(room.coin_detection_mode, mode);
        for (const field of ["coin_detection_roi", "evidence", "attempt"])
          assert.equal(Object.hasOwn(room, field), false);
      }
    }
    const response = await fetch(instance.url + "/rooms/1", {
      headers: { cookie },
    });
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.ok(
      html.includes(
        mode === "off" ? "Host-confirmed result" : "AI-assisted result",
      ),
    );
    assert.ok(
      !html.includes(
        mode === "off" ? "AI-assisted result" : "Host-confirmed result",
      ),
    );
  }
});

async function until<T>(
  read: () => Promise<T> | T,
  accept: (value: T) => boolean,
  timeout = 12000,
) {
  const end = Date.now() + timeout;
  let value: T;
  do {
    value = await read();
    if (accept(value)) return value;
    await delay(100);
  } while (Date.now() < end);
  throw new Error("Condition timed out: " + JSON.stringify(value!));
}

test("coin detection: server countdown, staff/automatic settlement, stops, retries and stale evidence", async (t) => {
  const sessions = new Map<string, Record<string, unknown>>();
  const requests: { method: string; id: string; time: number }[] = [];
  let backend = "yolox";
  let defaultResponse: Record<string, unknown> = {
    status: "waiting",
    message: "Ready. Toss now.",
    frame_age_ms: 0,
  };
  const fake = createServer(async (req, res) => {
    assert.equal(req.headers.authorization, `Bearer ${token}`);
    if (req.url === "/health") {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          ready: true,
          backend,
          supported_modes:
            backend === "gemini" ? ["staff"] : ["staff", "automatic"],
        }),
      );
      return;
    }
    const id = req.url!.split("/").pop()!;
    requests.push({ method: req.method!, id, time: Date.now() });
    if (req.method === "PUT") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      assert.ok(["staff", "automatic"].includes(body.mode));
      assert.equal(
        body.url,
        "https://camera.example.com/rtc/v1/whep/?app=live&stream=coins",
      );
      sessions.set(id, structuredClone(defaultResponse));
    }
    if (req.method === "DELETE") sessions.delete(id);
    if (!sessions.has(id) && req.method !== "DELETE") {
      res.writeHead(404);
      res.end("{}");
      return;
    }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(sessions.get(id) || { status: "unavailable" }));
  });
  await new Promise<void>((resolve) => fake.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => fake.close(() => resolve())));
  const address = fake.address() as { port: number };
  const instance = await startTestServer(undefined, "", {
    COIN_DETECTOR_URL: `http://127.0.0.1:${address.port}`,
    COIN_DETECTOR_TOKEN: token,
  });
  const db = new DatabaseSync(join(instance.dataDir, "game.sqlite"));
  t.after(async () => {
    await instance.stop(false);
    db.close();
    await instance.stop();
  });
  let cookie = "";
  async function call(
    path: string,
    body?: object,
    method = body ? "POST" : "GET",
    auth = cookie,
  ) {
    const response = await fetch(instance.url + "/api" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-KK-Portal": "admin",
        ...(auth ? { cookie: auth } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return {
      status: response.status,
      data: await response.json(),
      cookie: response.headers.get("set-cookie")?.split(";")[0],
    };
  }
  cookie = (
    await call("/login", {
      email: "admin@local.invalid",
      password: "MidnightAdmin123!",
    })
  ).cookie!;
  assert.equal(
    (await call("/admin/rooms/1/detection", undefined, "GET", "")).status,
    401,
  );
  assert.equal(
    (await call("/admin/rooms/1/detection")).data.settings.mode,
    "off",
  );
  assert.equal(
    (
      await call(
        "/admin/rooms/1/detection",
        { mode: "automatic", roi: [0, 0, 2, 1] },
        "PUT",
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await call(
        "/admin/rooms/1/stream",
        {
          stream_provider: "srs",
          srs_whep_url:
            "https://camera.example.com/rtc/v1/whep/?app=live&stream=coins",
        },
        "PUT",
      )
    ).status,
    200,
  );
  let round = 0;
  async function start(mode: string) {
    assert.equal(
      (
        await call(
          "/admin/rooms/1/detection",
          { mode, roi: [0, 0, 1, 1] },
          "PUT",
        )
      ).status,
      200,
    );
    assert.equal(
      (await call("/admin/rooms/1/action", { action: "start" })).status,
      200,
    );
    round++;
  }
  async function close() {
    await seedJoinedPlayers(db, 1);
    db.prepare("UPDATE rooms SET closes_at=? WHERE id=1").run(Date.now() - 100);
  }
  async function attempt() {
    return (await call("/admin/rooms/1/detection")).data.attempt;
  }
  async function waitStatus(status: string) {
    return until(attempt, (a) => a?.status === status);
  }
  async function manual() {
    assert.equal(
      (
        await call("/admin/rooms/1/action", {
          action: "settle",
          result: "kara",
          round_number: round,
        })
      ).status,
      200,
    );
  }
  function roomStatus() {
    return (
      db.prepare("SELECT status FROM rooms WHERE id=1").get() as {
        status: string;
      }
    ).status;
  }

  await t.test(
    "no media session during betting; old rounds and active settings edits are rejected",
    async () => {
      await start("staff");
      await delay(2100);
      assert.equal(requests.length, 0);
      assert.equal(
        (
          await call(
            "/admin/rooms/1/detection",
            { mode: "automatic", roi: [0, 0, 1, 1] },
            "PUT",
          )
        ).status,
        400,
      );
      await close();
      await waitStatus("waiting");
      assert.ok(requests.some((r) => r.method === "PUT"));
      assert.equal(
        (
          await call("/admin/rooms/1/action", {
            action: "settle",
            result: "kara",
            round_number: round - 1,
          })
        ).status,
        409,
      );
    },
  );
  await t.test(
    "staff suggestions cannot settle until confirmed, and settle only once",
    async () => {
      const a = await attempt();
      sessions.set(a.id, {
        status: "proposed",
        message: "Read three coins.",
        frame_age_ms: 0,
        evidence,
      });
      await waitStatus("proposed");
      await delay(5200);
      assert.equal(roomStatus(), "closed");
      assert.equal(
        (
          await call("/admin/rooms/1/detection", {
            action: "confirm",
            round_number: round,
            attempt_id: a.id,
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await call("/admin/rooms/1/detection", {
            action: "confirm",
            round_number: round,
            attempt_id: a.id,
          })
        ).status,
        409,
      );
      assert.equal(
        (
          db.prepare("SELECT COUNT(*) n FROM rounds WHERE room_id=1").get() as {
            n: number;
          }
        ).n,
        1,
      );
    },
  );
  await t.test(
    "automatic review can be stopped; retry creates a new attempt and settles after five seconds",
    async () => {
      defaultResponse = {
        status: "proposed",
        message: "Three coins.",
        frame_age_ms: 0,
        evidence,
      };
      await start("automatic");
      const player = db
        .prepare("SELECT id FROM users WHERE username='player'")
        .get()!.id;
      db.prepare("UPDATE users SET balance=balance-1000 WHERE id=?").run(
        player,
      );
      db.prepare(
        "INSERT INTO bets(user_id,room_id,round_number,side,amount,created) VALUES(?,1,?,'kara',1000,?)",
      ).run(player, round, Date.now());
      db.prepare("UPDATE rooms SET pool_kara=1000 WHERE id=1").run();
      await close();
      const a = await waitStatus("proposed");
      assert.ok(a.settle_at > Date.now());
      assert.equal(roomStatus(), "closed");
      assert.equal(
        (
          await call("/admin/rooms/1/detection", {
            action: "stop",
            round_number: round,
            attempt_id: a.id,
          })
        ).status,
        200,
      );
      await delay(5600);
      assert.equal(roomStatus(), "closed");
      assert.equal((await attempt()).status, "stopped");
      assert.equal(
        db.prepare("SELECT balance FROM users WHERE id=?").get(player)!.balance,
        99000,
      );
      assert.equal(
        (
          await call("/admin/rooms/1/detection", {
            action: "retry",
            round_number: round,
          })
        ).status,
        200,
      );
      const b = await waitStatus("proposed");
      assert.notEqual(b.id, a.id);
      await until(roomStatus, (s) => s === "settled");
      assert.equal(
        db.prepare("SELECT balance FROM users WHERE id=?").get(player)!.balance,
        99950,
      );
      assert.equal(
        db
          .prepare("SELECT payout FROM bets WHERE room_id=1 AND round_number=?")
          .get(round)!.payout,
        950,
      );
      const audit = (await call("/admin/audit")).data.audit.find(
        (a: { action: string }) => a.action.includes("automatic"),
      );
      assert.equal(audit.name, "AI detector");
    },
  );
  await t.test(
    "stale or inconsistent evidence holds for manual fallback",
    async () => {
      defaultResponse = {
        status: "proposed",
        message: "Stale",
        frame_age_ms: 5000,
        evidence,
      };
      await start("automatic");
      await close();
      await waitStatus("unavailable");
      assert.equal(roomStatus(), "closed");
      await manual();
      defaultResponse = {
        status: "proposed",
        frame_age_ms: 0,
        evidence: { ...evidence, winner: "krus" },
      };
      await start("automatic");
      await close();
      await waitStatus("unavailable");
      assert.equal(roomStatus(), "closed");
      await manual();
    },
  );
  await t.test(
    "lost detector sessions and expired worker ownership require explicit retry",
    async () => {
      defaultResponse = {
        status: "waiting",
        message: "Ready",
        frame_age_ms: 0,
      };
      await start("automatic");
      await close();
      const a = await waitStatus("waiting");
      sessions.delete(a.id);
      await waitStatus("unavailable");
      assert.equal(roomStatus(), "closed");
      await manual();
      await start("automatic");
      await close();
      const b = await waitStatus("waiting");
      db.prepare(
        "UPDATE coin_detection_attempts SET owner='previous-process',lease_until=0 WHERE id=?",
      ).run(b.id);
      await waitStatus("unavailable");
      assert.equal(roomStatus(), "closed");
      await manual();
    },
  );
  await t.test(
    "Gemini uses nullable confidence, requires staff confirmation, and settles only once",
    async () => {
      backend = "gemini";
      const geminiEvidence = {
        ...evidence,
        backend: "gemini",
        model_name: "gemini-3.5-flash-lite",
        model_version: "gemini-3.5-flash-lite",
        captured_at: Date.now(),
        coins: evidence.coins.map((c) => ({ ...c, confidence: null })),
      };
      const info = (await call("/admin/rooms/1/detection")).data;
      assert.equal(info.capabilities.backend, "gemini");
      assert.deepEqual(info.capabilities.supported_modes, ["staff"]);
      assert.equal(
        (
          await call(
            "/admin/rooms/1/detection",
            { mode: "automatic", roi: [0, 0, 1, 1] },
            "PUT",
          )
        ).status,
        409,
      );
      defaultResponse = {
        status: "proposed",
        backend,
        frame_age_ms: 0,
        evidence: geminiEvidence,
      };
      await start("staff");
      const player = db
        .prepare("SELECT id FROM users WHERE username='player'")
        .get()!.id;
      const balance = Number(
        db.prepare("SELECT balance FROM users WHERE id=?").get(player)!.balance,
      );
      db.prepare("UPDATE users SET balance=balance-1000 WHERE id=?").run(
        player,
      );
      db.prepare(
        "INSERT INTO bets(user_id,room_id,round_number,side,amount,created) VALUES(?,1,?,'kara',1000,?)",
      ).run(player, round, Date.now());
      db.prepare("UPDATE rooms SET pool_kara=1000 WHERE id=1").run();
      await close();
      const a = await waitStatus("proposed");
      assert.equal(a.evidence.coins[0].confidence, null);
      assert.equal(a.settle_at, null);
      await delay(5200);
      assert.equal(roomStatus(), "closed");
      const confirmations = await Promise.all(
        [1, 2].map(() =>
          call("/admin/rooms/1/detection", {
            action: "confirm",
            round_number: round,
            attempt_id: a.id,
          }),
        ),
      );
      assert.deepEqual(confirmations.map((r) => r.status).sort(), [200, 409]);
      assert.equal(
        Number(
          db.prepare("SELECT balance FROM users WHERE id=?").get(player)!
            .balance,
        ),
        balance - 50,
      );
      assert.equal(
        db
          .prepare(
            "SELECT COUNT(*) n FROM rounds WHERE room_id=1 AND round_number=?",
          )
          .get(round)!.n,
        1,
      );
    },
  );
  await t.test(
    "Gemini backend rejects pre-existing automatic rooms before starting a session",
    async () => {
      await start("staff");
      db.prepare(
        "UPDATE rooms SET coin_detection_mode='automatic' WHERE id=1",
      ).run();
      const count = requests.filter((r) => r.method === "PUT").length;
      await close();
      const a = await waitStatus("unavailable");
      assert.match(a.message, /staff confirmation/);
      assert.equal(requests.filter((r) => r.method === "PUT").length, count);
      assert.equal(roomStatus(), "closed");
      await manual();
    },
  );
  await t.test(
    "invalid Gemini metadata, legacy null confidence, and Gemini automatic evidence cannot settle",
    async () => {
      const geminiEvidence = {
        ...evidence,
        backend: "gemini",
        model_name: "gemini-3.5-flash-lite",
        model_version: "gemini-3.5-flash-lite",
        captured_at: Date.now(),
        coins: evidence.coins.map((c) => ({ ...c, confidence: null })),
      };
      for (const invalid of [
        { ...geminiEvidence, model_version: "" },
        { ...geminiEvidence, captured_at: Date.now() - 200000 },
        { ...geminiEvidence, coins: evidence.coins },
        { ...evidence, coins: geminiEvidence.coins },
        { ...geminiEvidence, backend: "unknown" },
      ]) {
        defaultResponse = {
          status: "proposed",
          frame_age_ms: 0,
          evidence: invalid,
        };
        await start("staff");
        await close();
        await waitStatus("unavailable");
        assert.equal(roomStatus(), "closed");
        await manual();
      }
      // Even a service claiming automatic support cannot pass Gemini evidence to settlement.
      backend = "yolox";
      defaultResponse = {
        status: "proposed",
        frame_age_ms: 0,
        evidence: geminiEvidence,
      };
      await start("automatic");
      await close();
      await waitStatus("unavailable");
      assert.equal(roomStatus(), "closed");
      await manual();
    },
  );
  await t.test(
    "Gemini quota failure allows manual fallback and changed live evidence blocks confirmation",
    async () => {
      backend = "gemini";
      defaultResponse = {
        status: "unavailable",
        frame_age_ms: 0,
        message: "Gemini quota reached. Confirm manually.",
      };
      await start("staff");
      await close();
      assert.match((await waitStatus("unavailable")).message, /quota reached/);
      await manual();
      defaultResponse = {
        status: "proposed",
        frame_age_ms: 0,
        evidence: {
          ...evidence,
          backend,
          model_name: "gemini-3.5-flash-lite",
          model_version: "gemini-3.5-flash-lite",
          captured_at: Date.now(),
          coins: evidence.coins.map((c) => ({ ...c, confidence: null })),
        },
      };
      await start("staff");
      await close();
      const a = await waitStatus("proposed");
      sessions.set(a.id, {
        status: "unavailable",
        frame_age_ms: 0,
        message: "Scene changed",
      });
      assert.equal(
        (
          await call("/admin/rooms/1/detection", {
            action: "confirm",
            round_number: round,
            attempt_id: a.id,
          })
        ).status,
        409,
      );
      assert.equal(roomStatus(), "closed");
      await manual();
      backend = "yolox";
    },
  );
  await t.test(
    "stream changes cancel pending automatic settlement",
    async () => {
      defaultResponse = {
        status: "proposed",
        message: "Three coins.",
        frame_age_ms: 0,
        evidence,
      };
      await start("automatic");
      await close();
      await waitStatus("proposed");
      assert.equal(
        (
          await call(
            "/admin/rooms/1/stream",
            { stream_provider: "off", srs_whep_url: "" },
            "PUT",
          )
        ).status,
        200,
      );
      assert.equal((await attempt()).status, "unavailable");
      await delay(5200);
      assert.equal(roomStatus(), "closed");
      await manual();
    },
  );
});
