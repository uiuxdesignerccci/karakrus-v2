import type { Room } from "../../shared/types/game";

type TossRoom = Pick<
  Room,
  | "id"
  | "round_number"
  | "status"
  | "coin_faces"
  | "toss_started_at"
  | "toss_reveals_at"
>;
const lanes = [
  { x: -2.05, z: 0, duration: 0.92, height: 3.3, yaw: -0.22 },
  { x: 0, z: 0.55, duration: 0.96, height: 3.6, yaw: 0.18 },
  { x: 2.05, z: -0.3, duration: 1, height: 3.4, yaw: -0.12 },
];
export const COIN_RADIUS = 0.64;
const ARC_RADIUS = 1.2;
const ARC_ANGLE = 0.7;
const SPIN_AT_ROLL = Math.PI * 2.3;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const discSupport = (lean: number) =>
  COIN_RADIUS * Math.abs(Math.sin(lean)) + 0.075 * Math.abs(Math.cos(lean));

export function coinMotionProfile(
  room: Pick<Room, "id" | "round_number">,
  index: number,
) {
  let seed =
    Math.imul(room.id, 73856093) ^ Math.imul(room.round_number, 19349663);
  seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  seed = (seed ^ (seed >>> 16)) >>> 0;
  const pattern = seed % 8;
  const count = pattern < 4 ? 0 : pattern < 7 ? 1 : 2;
  const firstRoller = (seed >>> 3) % 3;
  const rolling = (index - firstRoller + 3) % 3 < count;
  const lane = (index + (seed >>> 6)) % 3;
  const direction = (seed + index) % 2 ? 1 : -1;
  return {
    ...lanes[lane]!,
    lane,
    rolling,
    direction,
    entry: lane * 0.018,
    fromX: rolling ? direction * ARC_RADIUS * (1 - Math.cos(ARC_ANGLE)) : 0,
    fromZ: rolling ? -ARC_RADIUS * Math.sin(ARC_ANGLE) : 0,
    finalSpin:
      SPIN_AT_ROLL + (rolling ? (ARC_RADIUS * ARC_ANGLE) / COIN_RADIUS : 0),
  };
}

export function coinPose(
  room: TossRoom,
  index: number,
  at: number,
  reducedMotion = false,
) {
  const profile = coinMotionProfile(room, index);
  const face =
    room.status === "settled" || room.status === "closed"
      ? (room.coin_faces?.[index] ?? null)
      : null;
  const finalAngle = face === "krus" ? Math.PI : 0;
  let x = profile.x,
    z = profile.z,
    rx = finalAngle,
    yaw = profile.yaw,
    height = 0;
  let spin = profile.finalSpin;
  let rollDistance = profile.rolling ? ARC_RADIUS * ARC_ANGLE : 0;
  let progress = 1;
  let phase = "idle";
  let motion = "idle";
  if (room.status === "closed" && !reducedMotion) {
    const duration = Math.max(
      1,
      (room.toss_reveals_at ?? at) - (room.toss_started_at ?? at),
    );
    progress = clamp(
      (at - (room.toss_started_at ?? at)) / (duration * profile.duration),
    );
    phase = progress < 1 ? "tossing" : face ? "idle" : "waiting";
    spin = SPIN_AT_ROLL * clamp(progress / 0.58);
    rollDistance = 0;
    x += profile.fromX;
    z += profile.fromZ;
    const rollHeading = Math.PI / 2;
    const initialYaw = profile.rolling ? rollHeading : profile.yaw;
    yaw = initialYaw + Math.sin(Math.PI * clamp(progress / 0.58)) * 0.2;
    if (progress < 0.22) {
      motion = "dropping";
      const t = clamp((progress - profile.entry) / (0.22 - profile.entry));
      rx = lerp(0.35, Math.PI * 2 + 0.42, t);
      const center = lerp(
        profile.height + COIN_RADIUS,
        discSupport(0.42),
        t * t,
      );
      height = Math.max(0, center - discSupport(rx));
    } else if (progress < 0.58) {
      motion = "bouncing";
      const second = progress >= 0.43;
      const t = second ? (progress - 0.43) / 0.15 : (progress - 0.22) / 0.21;
      height = (second ? 0.25 : 0.8) * 4 * t * (1 - t);
      rx = second
        ? lerp(
            Math.PI * 4 + 0.32,
            Math.PI * 6 +
              (profile.rolling || !face ? Math.PI / 2 : finalAngle + 0.24),
            t,
          )
        : lerp(Math.PI * 2 + 0.42, Math.PI * 4 + 0.32, t);
    } else if (profile.rolling && progress < 0.86) {
      motion = "rolling";
      const t = (progress - 0.58) / 0.28;
      const angle = ARC_ANGLE * easeOut(t);
      x =
        profile.x +
        profile.direction *
          ARC_RADIUS *
          (Math.cos(angle) - Math.cos(ARC_ANGLE));
      z = profile.z + ARC_RADIUS * (Math.sin(angle) - Math.sin(ARC_ANGLE));
      yaw = Math.atan2(Math.cos(angle), profile.direction * Math.sin(angle));
      rx = Math.PI / 2;
      rollDistance = ARC_RADIUS * angle;
      spin = SPIN_AT_ROLL + rollDistance / COIN_RADIUS;
    } else if (progress < 1) {
      motion = "wobbling";
      const start = profile.rolling ? 0.86 : 0.58;
      const t = clamp((progress - start) / (1 - start));
      const ease = easeOut(t);
      const startLean =
        profile.rolling || !face ? Math.PI / 2 : finalAngle + 0.24;
      const startHeading = profile.rolling
        ? Math.PI / 2 - profile.direction * ARC_ANGLE
        : profile.yaw;
      x = profile.x;
      z = profile.z;
      rx =
        lerp(startLean, face ? finalAngle : Math.PI / 2, ease) +
        Math.sin(t * Math.PI * 5) * (1 - t) * 0.16;
      yaw =
        lerp(startHeading, profile.yaw, ease) +
        Math.sin(t * Math.PI * 6) * (1 - t) * 0.09;
      spin = profile.finalSpin;
      rollDistance = profile.rolling ? ARC_RADIUS * ARC_ANGLE : 0;
    } else {
      motion = face ? "idle" : "waiting";
      x = profile.x;
      z = profile.z;
      yaw = profile.yaw;
      spin = profile.finalSpin;
      rollDistance = profile.rolling ? ARC_RADIUS * ARC_ANGLE : 0;
      rx = face ? finalAngle : Math.PI / 2 + Math.sin(at / 140) * 0.03;
      if (!face) spin += (at - (room.toss_started_at ?? at)) / 350;
    }
  }
  // The disc's support height is unchanged by spin about its own face normal.
  const support = discSupport(rx);
  return {
    x,
    y: support + height + 0.01,
    z,
    rx,
    yaw,
    spin,
    rollDistance,
    progress,
    phase,
    motion,
    face,
    height,
  };
}
