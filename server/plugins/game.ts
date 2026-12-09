import { expireSessions } from "../utils/sessions";
import { db } from "../utils/db";
import { closeExpired, advanceAlgorithmRooms } from "../utils/game";
import { cleanChatLimits } from "../utils/chat";
import { limit } from "../utils/auth";
import { heartbeat, closeStreams } from "../utils/events";
import { expirePresence } from "../utils/presence";
import { deliverPushBatch } from "../utils/push";
export default defineNitroPlugin((nitro) => {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let active: Promise<void> = Promise.resolve();
  let pushTimer: ReturnType<typeof setTimeout>;
  let pushActive = Promise.resolve();
  function schedulePush() {
    pushTimer = setTimeout(() => {
      pushActive = deliverPushBatch()
        .catch(() => console.error("Push worker failed."))
        .finally(() => { if (!stopped) schedulePush(); });
    }, 1000);
    pushTimer.unref();
  }
  async function maintain() {
    await expirePresence();
    await closeExpired();
    await advanceAlgorithmRooms();
    cleanChatLimits();
    const now = Date.now();
    for (const [key, state] of limit) if (state.until < now) limit.delete(key);
    await expireSessions();
    heartbeat();
  }
  function schedule() {
    timer = setTimeout(() => {
      active = maintain()
        .catch((error) => console.error("Game maintenance failed:", error))
        .finally(() => {
          if (!stopped) schedule();
        });
    }, 1000);
    timer.unref();
  }
  schedule();
  schedulePush();
  nitro.hooks.hook("close", async () => {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(pushTimer);
    await Promise.all([active, pushActive]);
    await closeStreams();
    await db.close();
  });
});
