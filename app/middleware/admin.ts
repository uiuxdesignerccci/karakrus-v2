import { staffHome, staffPageAllowed } from "#shared/utils/permissions";
export default defineNuxtRouteMiddleware(async (to) => {
  const { user, refresh } = useAccount("admin");
  await refresh();
  if (user.value?.role !== "admin") return navigateTo("/admin/login");
  if (!staffPageAllowed(to.path, user.value)) {
    if (to.path === "/admin" || to.path === "/admin/")
      return navigateTo(staffHome(user.value));
    throw createError({
      statusCode: 403,
      statusMessage: "Access denied",
      message:
        "Your role or room assignments do not allow access to this page.",
    });
  }
});
