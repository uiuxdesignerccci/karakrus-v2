import { randomUUID } from "node:crypto";
import type {
  DetectionAttempt,
  DetectionEvidence,
  DetectionSettings,
  DetectionMode,
  DetectionBackend,
  DetectorCapabilities,
  RoomDetection,
} from "../../shared/types/detection";
import type { RoomRecord } from "../types/records";
import { all, get, getForUpdate, run, transaction } from "./db";
import { broadcast } from "./events";
import { fail } from "./errors";
import { settleRoom } from "./settlement";

const owner = randomUUID();
const activeStatuses = ["connecting", "waiting", "detecting", "proposed"];
export interface AttemptRecord extends Omit<DetectionAttempt, "evidence"> {
  room_id: number;
  evidence: string | null;
  snapshot: string | null;
  created: number;
  owner: string;
  lease_until: number;
  source_url: string;
}
interface DetectorResponse {
  _request_ms?: number;
  _received_at?: number;
  status: "connecting" | "waiting" | "detecting" | "proposed" | "unavailable";
  backend?: DetectionBackend;
  message: string;
  frame_age_ms: number | null;
  evidence?: DetectionEvidence;
  snapshot?: string;
}
export function detectionConfigured() {
  return Boolean(
    process.env.COIN_DETECTOR_URL && process.env.COIN_DETECTOR_TOKEN,
  );
}
export function validateDetectionSettings(
  value: DetectionSettings,
): DetectionSettings {
  if (!["off", "staff", "automatic"].includes(value.mode))
    fail("Choose a detection mode.");
  const r = value.roi;
  if (
    !Array.isArray(r) ||
    r.length !== 4 ||
    r.some(
      (v) => typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1,
    ) ||
    r[2]! < 0.1 ||
    r[3]! < 0.1 ||
    r[0]! + r[2]! > 1.000001 ||
    r[1]! + r[3]! > 1.000001
  )
    fail("Choose a crop within the video, at least 10% wide and high.");
  return { mode: value.mode, roi: r };
}
export async function latestAttempt(
  room: Pick<RoomRecord, "id" | "round_number">,
) {
  return get<AttemptRecord>(
    "SELECT * FROM coin_detection_attempts WHERE room_id=? AND round_number=? ORDER BY created DESC,id DESC LIMIT 1",
    room.id,
    room.round_number,
  );
}
export async function roomDetection(room: RoomRecord): Promise<RoomDetection> {
  const [a, capabilities] = await Promise.all([
    latestAttempt(room),
    detectorCapabilities(),
  ]);
  return {
    configured: capabilities?.ready === true,
    capabilities,
    settings: {
      mode: room.coin_detection_mode,
      roi: JSON.parse(room.coin_detection_roi),
    },
    attempt: a
      ? {
          id: a.id,
          round_number: a.round_number,
          status: a.status,
          message: a.message,
          evidence: a.evidence ? JSON.parse(a.evidence) : null,
          settle_at: a.settle_at,
        }
      : null,
  };
}
export async function detectorRequest<T = DetectorResponse>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T & { _request_ms: number; _received_at: number }> {
  if (!detectionConfigured()) fail("The coin detector is not configured.", 503);
  const started = Date.now();
  const baseUrl = process.env.COIN_DETECTOR_URL!;
  const url = new URL(
    path.replace(/^\/+/, ""),
    baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`,
  );
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.COIN_DETECTOR_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(2500),
    redirect: "error",
  });
  if (!response.ok)
    throw new Error(`Detector request failed (${response.status}).`);
  const reader = response.body!.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 500000) throw new Error("Detector response is too large.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  return {
    ...JSON.parse(Buffer.concat(chunks).toString("utf8")),
    _request_ms: Date.now() - started,
    _received_at: Date.now(),
  };
}
export async function detectorCapabilities(): Promise<DetectorCapabilities | null> {
  if (!detectionConfigured()) return null;
  try {
    const c = await detectorRequest<DetectorCapabilities>("/health");
    if (
      c.ready !== true ||
      !["yolox", "gemini"].includes(c.backend) ||
      !Array.isArray(c.supported_modes) ||
      !c.supported_modes.includes("staff") ||
      c.supported_modes.some((mode) => !["staff", "automatic"].includes(mode))
    )
      return null;
    return {
      ready: true,
      backend: c.backend,
      supported_modes: c.backend === "gemini" ? ["staff"] : c.supported_modes,
    };
  } catch {
    return null;
  }
}
export function requireDetectionMode(
  capabilities: DetectorCapabilities | null,
  mode: DetectionMode,
) {
  if (mode === "off") return;
  if (!capabilities?.ready)
    fail("The coin detector is not ready. Check its configuration.", 503);
  if (!capabilities.supported_modes.includes(mode))
    fail(
      "Gemini requires staff confirmation. Change the room to staff mode between rounds.",
      409,
    );
}
export function validateProposal(
  response: DetectorResponse,
  mode: DetectionMode = "staff",
): DetectionEvidence {
  const e = response.evidence;
  const gemini = e?.backend === "gemini";
  if (
    response.status !== "proposed" ||
    typeof response.frame_age_ms !== "number" ||
    response.frame_age_ms < 0 ||
    response.frame_age_ms +
      (response._request_ms || 0) +
      (response._received_at ? Date.now() - response._received_at : 0) >
      1500 ||
    !e ||
    (e.backend !== undefined && !["gemini", "yolox"].includes(e.backend)) ||
    (response.backend !== undefined &&
      response.backend !== (e.backend ?? "yolox")) ||
    !/^[a-f0-9]{64}$/.test(e.model) ||
    !Array.isArray(e.coins) ||
    e.coins.length !== 3
  )
    fail(
      "The detected result is no longer fresh. Retry detection or confirm manually.",
      409,
    );
  if (
    gemini &&
    (mode !== "staff" ||
      !/^gemini-[a-zA-Z0-9.-]+$/.test(e.model_name || "") ||
      !/^[a-zA-Z0-9._-]{1,128}$/.test(e.model_version || "") ||
      !Number.isSafeInteger(e.captured_at) ||
      e.captured_at! <= 0 ||
      e.captured_at! > Date.now() + 5000 ||
      Date.now() - e.captured_at! > 180000)
  )
    fail(
      "Gemini evidence requires a current capture and staff confirmation.",
      409,
    );
  for (const c of e.coins) {
    if (
      !c ||
      !["kara", "krus"].includes(c.side) ||
      (gemini
        ? c.confidence !== null
        : typeof c.confidence !== "number" ||
          !Number.isFinite(c.confidence) ||
          c.confidence < 0.9 ||
          c.confidence > 1) ||
      !Array.isArray(c.box) ||
      c.box.length !== 4 ||
      c.box.some((n) => !Number.isFinite(n) || n <= 0.005 || n >= 0.995) ||
      c.box[2] - c.box[0] < 0.04 ||
      c.box[3] - c.box[1] < 0.04
    )
      fail("The detector returned invalid coin evidence.", 409);
  }
  for (let i = 0; i < e.coins.length; i++) {
    for (const b of e.coins.slice(i + 1)) {
      const a = e.coins[i]!;
      if (
        Math.min(a.box[2], b.box[2]) > Math.max(a.box[0], b.box[0]) &&
        Math.min(a.box[3], b.box[3]) > Math.max(a.box[1], b.box[1])
      )
        fail("Overlapping coin evidence cannot settle a round.", 409);
    }
  }
  const winner =
    e.coins.filter((c) => c.side === "kara").length >= 2 ? "kara" : "krus";
  if (e.winner !== winner)
    fail("The detected winner does not match the coin count.", 409);
  return e;
}
export async function interruptDetection(roomId: number, message: string) {
  await run(
    "UPDATE coin_detection_attempts SET status='unavailable',message=?,settle_at=NULL WHERE room_id=? AND status IN ('connecting','waiting','detecting','proposed')",
    message,
    roomId,
  );
}
/** Caller holds the room lock. Creating an attempt never opens the media connection. */
export async function createAttempt(room: RoomRecord) {
  const previous = await latestAttempt(room);
  const created = Math.max(Date.now(), (previous?.created || 0) + 1);
  const id = randomUUID();
  await run(
    "INSERT INTO coin_detection_attempts(id,room_id,round_number,status,message,created,owner,lease_until,source_url) VALUES(?,?,?,'connecting',?,?,?,?,?)",
    id,
    room.id,
    room.round_number,
    "Betting closed. Connecting to the coin camera…",
    created,
    owner,
    Date.now() + 15000,
    room.srs_whep_url,
  );
  return (await get<AttemptRecord>(
    "SELECT * FROM coin_detection_attempts WHERE id=?",
    id,
  ))!;
}
async function stopSession(id: string) {
  if (detectionConfigured())
    await detectorRequest(`/sessions/${id}`, "DELETE").catch(() => {});
}
export { stopSession };

async function reconcileRoom(id: number) {
  const task = await transaction(async () => {
    const room = await getForUpdate<RoomRecord>(
      "SELECT * FROM rooms WHERE id=?",
      id,
    );
    if (
      !room ||
      room.game_mode !== "live" ||
      room.status !== "closed" ||
      room.coin_detection_mode === "off"
    )
      return;
    let a = await latestAttempt(room);
    if (!a) a = await createAttempt(room);
    if (!activeStatuses.includes(a.status)) return;
    if (a.owner !== owner) {
      if (a.lease_until > Date.now()) return;
      await interruptDetection(
        id,
        "Detection worker restarted. Retry detection before a new toss.",
      );
      broadcast();
      return;
    }
    if (room.stream_provider !== "srs" || room.srs_whep_url !== a.source_url) {
      await interruptDetection(id, "The coin stream changed. Retry detection.");
      broadcast();
      return;
    }
    await run(
      "UPDATE coin_detection_attempts SET lease_until=? WHERE id=?",
      Date.now() + 15000,
      a.id,
    );
    return { room, attempt: a };
  });
  if (!task) return;
  const { room, attempt: a } = task;
  let response: DetectorResponse;
  try {
    requireDetectionMode(
      await detectorCapabilities(),
      room.coin_detection_mode,
    );
    // PUT is idempotent; a restarted detector must never silently recreate a proposal.
    response = await detectorRequest(
      `/sessions/${a.id}`,
      a.status === "connecting" ? "PUT" : "GET",
      a.status === "connecting"
        ? {
            room_id: room.id,
            round_number: room.round_number,
            url: room.srs_whep_url,
            roi: JSON.parse(room.coin_detection_roi),
            mode: room.coin_detection_mode,
          }
        : undefined,
    );
    if (
      ![
        "connecting",
        "waiting",
        "detecting",
        "proposed",
        "unavailable",
      ].includes(response.status)
    )
      throw new Error("Invalid detector status.");
  } catch (error) {
    const message =
      error instanceof Error &&
      error.message.startsWith("Gemini requires staff confirmation")
        ? error.message
        : "Detector unavailable or restarted. Retry detection or confirm manually.";
    await transaction(async () => {
      await getForUpdate("SELECT id FROM rooms WHERE id=?", room.id);
      await run(
        "UPDATE coin_detection_attempts SET status='unavailable',message=?,settle_at=NULL WHERE id=? AND status IN ('connecting','waiting','detecting','proposed')",
        message,
        a.id,
      );
    });
    await stopSession(a.id);
    broadcast();
    return;
  }
  let finished = false;
  await transaction(async () => {
    const current = await getForUpdate<RoomRecord>(
      "SELECT * FROM rooms WHERE id=?",
      room.id,
    );
    const latest = current && (await latestAttempt(current));
    if (
      !current ||
      current.game_mode !== "live" ||
      current.status !== "closed" ||
      current.coin_detection_mode === "off" ||
      !latest ||
      latest.id !== a.id ||
      !activeStatuses.includes(latest.status)
    ) {
      finished = true;
      return;
    }
    if (
      current.srs_whep_url !== a.source_url ||
      current.stream_provider !== "srs"
    ) {
      await interruptDetection(
        current.id,
        "The coin stream changed. Retry detection.",
      );
      finished = true;
      return;
    }
    let evidence: DetectionEvidence | null = null;
    if (response.status === "proposed") {
      try {
        evidence = validateProposal(response, current.coin_detection_mode);
      } catch {
        response = {
          status: "unavailable",
          message: "Invalid or stale result. Retry detection.",
          frame_age_ms: null,
        };
      }
    }
    if (
      latest.status === "proposed" &&
      (response.status !== "proposed" ||
        (latest.evidence &&
          evidence &&
          JSON.stringify(JSON.parse(latest.evidence)) !==
            JSON.stringify(evidence)))
    ) {
      response = {
        status: "unavailable",
        message:
          "The proposed result changed. Retry detection or confirm manually.",
        frame_age_ms: null,
      };
      evidence = null;
    }
    const deadline =
      response.status === "proposed" &&
      current.coin_detection_mode === "automatic"
        ? (latest.settle_at ?? Date.now() + 5000)
        : null;
    const snapshot =
      typeof response.snapshot === "string" &&
      response.snapshot.length <= 300000 &&
      /^[A-Za-z0-9+/=]+$/.test(response.snapshot)
        ? response.snapshot
        : latest.snapshot;
    await run(
      "UPDATE coin_detection_attempts SET status=?,message=?,evidence=?,snapshot=?,settle_at=? WHERE id=?",
      response.status,
      String(response.message || "").slice(0, 300),
      evidence ? JSON.stringify(evidence) : latest.evidence,
      snapshot,
      deadline,
      a.id,
    );
    if (evidence && deadline !== null && Date.now() >= deadline) {
      await settleRoom(current, evidence.winner, null, "automatic", a.id);
      finished = true;
    }
    if (response.status === "unavailable") finished = true;
    if (
      latest.status !== response.status ||
      deadline !== latest.settle_at ||
      finished
    )
      broadcast();
  });
  if (finished) await stopSession(a.id);
}
let busy = false;
export async function reconcileDetections() {
  if (busy || !detectionConfigured()) return;
  busy = true;
  try {
    const rooms = await all<{ id: number }>(
      "SELECT id FROM rooms WHERE game_mode='live' AND status='closed' AND coin_detection_mode!='off'",
    );
    // Small batches bound simultaneous inference/control requests on CPU deployments.
    for (let i = 0; i < rooms.length; i += 4)
      await Promise.all(
        rooms
          .slice(i, i + 4)
          .map((r) =>
            reconcileRoom(r.id).catch((error) =>
              console.error("Coin detection reconciliation failed:", error),
            ),
          ),
      );
    const ended = await all<{ id: string }>(
      "SELECT a.id FROM coin_detection_attempts a JOIN rooms r ON r.id=a.room_id WHERE a.owner=? AND a.lease_until>0 AND (r.status!='closed' OR r.round_number!=a.round_number OR a.status IN ('stopped','unavailable','settled'))",
      owner,
    );
    for (const a of ended) {
      await stopSession(a.id);
      await run(
        "UPDATE coin_detection_attempts SET lease_until=0 WHERE id=?",
        a.id,
      );
    }
  } finally {
    busy = false;
  }
}
export async function closeDetections() {
  const attempts = await all<{ id: string }>(
    "SELECT id FROM coin_detection_attempts WHERE owner=? AND status IN ('connecting','waiting','detecting','proposed')",
    owner,
  );
  for (const a of attempts) {
    await run(
      "UPDATE coin_detection_attempts SET status='unavailable',message='Application restarted. Retry detection.',settle_at=NULL,lease_until=0 WHERE id=?",
      a.id,
    );
    await stopSession(a.id);
  }
}
