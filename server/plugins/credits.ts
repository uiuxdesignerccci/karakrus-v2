import { reconcileCreditPurchases } from "../utils/creditPurchases";

export default defineNitroPlugin((nitro) => {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let active: Promise<void> = Promise.resolve();
  function schedule() {
    timer = setTimeout(() => {
      active = reconcileCreditPurchases()
        .catch(() => console.error("Credit reconciliation failed."))
        .finally(() => {
          if (!stopped) schedule();
        });
    }, 15000);
    timer.unref();
  }
  schedule();
  nitro.hooks.hook("close", async () => {
    stopped = true;
    clearTimeout(timer);
    await active;
  });
});
