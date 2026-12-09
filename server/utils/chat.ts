import { fail } from "./errors";
const sends = new Map<string, number[]>();
export function chatLimit(
  userId: number,
  roomId: number,
  kind: "message" | "reaction" = "message",
) {
  const key = `${kind}:${userId}:${roomId}`,
    now = Date.now();
  const recent = (sends.get(key) || []).filter((time) => time > now - 10000);
  if (recent.length >= (kind === "message" ? 5 : 30))
    fail(
      kind === "message"
        ? "Send up to five messages every ten seconds. Please wait."
        : "Too many reactions. Please wait a moment.",
      429,
    );
  recent.push(now);
  sends.set(key, recent);
}
export function cleanChatLimits() {
  const cutoff = Date.now() - 10000;
  for (const [key, times] of sends)
    if (times[times.length - 1]! <= cutoff) sends.delete(key);
}
