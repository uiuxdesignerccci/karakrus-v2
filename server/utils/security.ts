import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { env } from "node:process";
import { emailConfigured } from "./email.ts";
export const production = env.NODE_ENV === "production";
if (
  production &&
  (!emailConfigured || (process.env.ADMIN_PASSWORD || "").length < 16)
)
  throw new Error(
    "Production requires GMAIL_USER, GMAIL_APP_PASSWORD, and ADMIN_PASSWORD (16+ characters).",
  );
export function hash(password: string) {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + scryptSync(password, salt, 64).toString("hex");
}
export function matches(password: string, stored: string) {
  const [salt, digest] = stored.split(":");
  if (!salt || !digest || !/^[a-f0-9]{128}$/.test(digest)) return false;
  return timingSafeEqual(
    scryptSync(password, salt, 64),
    Buffer.from(digest, "hex"),
  );
}
export const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");
