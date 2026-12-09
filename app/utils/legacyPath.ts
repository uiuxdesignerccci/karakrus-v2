export function legacyPath(pathname: string, hash: string): string | null {
  const admin = pathname === "/admin.html";
  if (!admin && pathname !== "/") return null;
  const path = hash.startsWith("#/") ? hash.slice(1) : "/";
  if (admin) {
    if (path === "/") return "/admin";
    if (path === "/rooms" || path === "/settings" || path === "/login")
      return "/admin" + path;
    const match = /^\/room\/(\d+)$/.exec(path);
    return match ? "/admin/rooms/" + match[1] : "/admin";
  }
  if (!hash.startsWith("#/")) return null;
  if (["/", "/login", "/register", "/lobby"].includes(path)) return path;
  const match = /^\/room\/(\d+)$/.exec(path);
  return match ? "/rooms/" + match[1] : "/";
}
