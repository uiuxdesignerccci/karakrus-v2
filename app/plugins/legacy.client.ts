export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.hooks.hookOnce("app:suspense:resolve", async () => {
    const target = legacyPath(location.pathname, location.hash);
    if (target)
      await nuxtApp.runWithContext(() => navigateTo(target, { replace: true }));
  });
});
