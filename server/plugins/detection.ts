import { closeExpired } from "../utils/game";
import { reconcileDetections, closeDetections } from "../utils/detection";

export default defineNitroPlugin((nitro) => {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let active: Promise<void> = Promise.resolve();
  function schedule() {
    timer = setTimeout(() => {
      active = (async () => {
        await closeExpired();
        await reconcileDetections();
      })()
        .catch((error) =>
          console.error("Coin detection maintenance failed:", error),
        )
        .finally(() => {
          if (!stopped) schedule();
        });
    }, 1000);
    timer.unref();
  }
  schedule();
  nitro.hooks.hook("close", async () => {
    stopped = true;
    clearTimeout(timer);
    await active;
    await closeDetections();
  });
});
