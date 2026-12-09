import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COIN_RADIUS,
  coinMotionProfile,
  coinPose,
} from "../../app/utils/coinMotion.ts";
import type { CoinFaces, Room } from "../../shared/types/game.ts";

const room = {
  id: 4,
  round_number: 1,
  status: "closed" as Room["status"],
  toss_started_at: 1000,
  toss_reveals_at: 5500,
  coin_faces: ["kara", "krus", "krus"] as CoinFaces | null,
};
test("all eight outcomes land correctly and never change after stopping", () => {
  for (let bits = 0; bits < 8; bits++) {
    const coin_faces = [0, 1, 2].map((i) =>
      bits & (1 << i) ? "kara" : "krus",
    ) as CoinFaces;
    const closed = { ...room, coin_faces };
    const settled = { ...closed, status: "settled" as const };
    for (let i = 0; i < 3; i++) {
      const end =
        room.toss_started_at + 4500 * coinMotionProfile(closed, i).duration;
      const firstLanding = coinPose(closed, i, end + 1);
      assert.equal(firstLanding.face, coin_faces[i]);
      assert.ok(
        Math.abs(
          Math.cos(firstLanding.rx) - (coin_faces[i] === "kara" ? 1 : -1),
        ) < 1e-10,
      );
      assert.equal(firstLanding.phase, "idle");
      for (const at of [end + 250, 6000, 15000]) {
        assert.deepEqual(coinPose(closed, i, at), firstLanding);
        assert.deepEqual(coinPose(settled, i, at), firstLanding);
      }
      const profile = coinMotionProfile(closed, i);
      if (!profile.rolling) {
        for (const progress of [0.59, 0.7, 0.85, 0.99]) {
          const pose = coinPose(
            closed,
            i,
            room.toss_started_at + 4500 * profile.duration * progress,
          );
          assert.equal(
            Math.sign(Math.cos(pose.rx)),
            coin_faces[i] === "kara" ? 1 : -1,
          );
        }
      }
    }
  }
});
test("coins drop with accelerating falls, then smaller independent bounces", () => {
  const impacts = new Set<number>();
  for (let i = 0; i < 3; i++) {
    const profile = coinMotionProfile(room, i);
    const poseAt = (p: number) =>
      coinPose(room, i, 1000 + 4500 * profile.duration * p);
    const a = poseAt(0.08),
      b = poseAt(0.13),
      c = poseAt(0.18);
    assert.equal(a.motion, "dropping");
    assert.ok(a.y > b.y && b.y > c.y);
    assert.ok(b.y - c.y > a.y - b.y);
    assert.ok(poseAt(0.325).height > poseAt(0.505).height);
    impacts.add(1000 + 4500 * profile.duration * 0.22);
  }
  assert.equal(impacts.size, 3);
});
test("occasional rim rolls slow down, follow curves, and match distance to rotation", () => {
  const counts = [0, 0, 0];
  for (let round = 1; round <= 300; round++) {
    const current = { ...room, round_number: round };
    const profiles = [0, 1, 2].map((i) => coinMotionProfile(current, i));
    const count = profiles.filter((profile) => profile.rolling).length;
    assert.ok(count <= 2);
    counts[count]!++;
    assert.equal(new Set(profiles.map((profile) => profile.lane)).size, 3);
    for (let i = 0; i < 3; i++) {
      const profile = profiles[i]!;
      const poseAt = (p: number) =>
        coinPose(current, i, 1000 + 4500 * profile.duration * p);
      if (!profile.rolling) {
        assert.equal(poseAt(0.7).motion, "wobbling");
        continue;
      }
      const a = poseAt(0.62),
        b = poseAt(0.82);
      assert.equal(a.motion, "rolling");
      assert.equal(b.motion, "rolling");
      assert.ok(Math.abs(a.rx - Math.PI / 2) < 1e-10);
      assert.ok(
        Math.abs(
          (b.spin - a.spin) * COIN_RADIUS - (b.rollDistance - a.rollDistance),
        ) < 1e-10,
      );
      assert.notEqual(a.yaw, b.yaw);
      const early = poseAt(0.65).rollDistance - poseAt(0.62).rollDistance;
      const late = poseAt(0.82).rollDistance - poseAt(0.79).rollDistance;
      assert.ok(late < early);
    }
    for (let at = 1000; at <= 6000; at += 100) {
      const poses = [0, 1, 2].map((i) => coinPose(current, i, at));
      for (let i = 0; i < 3; i++) {
        const p = poses[i]!;
        assert.ok(Math.abs(p.x) < 2.5 && p.z > -1.1 && p.z < 0.6);
        for (let j = i + 1; j < 3; j++) {
          const q = poses[j]!;
          assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > COIN_RADIUS * 2);
        }
      }
    }
  }
  assert.ok(counts[0]! > 100 && counts[0]! < 200);
  assert.ok(counts[1]! > counts[2]! && counts[2]! > 10);
});
test("drop profiles remain repeatable and missing targets never produce a false landing", () => {
  const progresses = new Set<number>();
  for (let i = 0; i < 3; i++) {
    const pose = coinPose(room, i, 2000);
    progresses.add(pose.progress);
    assert.equal(pose.face, room.coin_faces![i]);
    const { face: _face, ...motion } = pose;
    const { face: _otherFace, ...otherMotion } = coinPose(
      { ...room, coin_faces: ["krus", "krus", "krus"] },
      i,
      2000,
    );
    assert.deepEqual(motion, otherMotion);
    assert.deepEqual(pose, coinPose({ ...room }, i, 2000));
    const missing = { ...room, coin_faces: null };
    const waiting = coinPose(missing, i, 6000);
    assert.equal(waiting.phase, "waiting");
    assert.ok(Math.abs(Math.cos(waiting.rx)) < 0.1);
    assert.notEqual(waiting.spin, coinPose(missing, i, 6200).spin);
    assert.equal(coinPose(room, i, 6000, true).phase, "idle");
    for (let at = 1000; at < 6500; at += 37) {
      const sample = coinPose(room, i, at);
      assert.ok(
        [sample.x, sample.y, sample.z, sample.rx, sample.yaw].every(
          Number.isFinite,
        ),
      );
      const rimClearance =
        0.64 * Math.abs(Math.sin(sample.rx)) +
        0.075 * Math.abs(Math.cos(sample.rx));
      assert.ok(sample.y >= rimClearance);
    }
  }
  assert.equal(progresses.size, 3);
});
