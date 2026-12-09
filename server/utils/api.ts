import {
  defineEventHandler,
  getHeader,
  setResponseStatus,
  type H3Event,
} from "h3";
import { fail } from "./errors";
import { auditFailure } from "./audit";
import { requirePermission } from "./rbac";
import type { Permission } from "../../shared/utils/permissions";

export function defineApiHandler<T>(
  handler: (event: H3Event) => T | Promise<T>,
  role?: "user" | "admin" | Permission,
) {
  return defineEventHandler(async (event) => {
    try {
      const origin = getHeader(event, "origin");
      if (!["GET", "HEAD", "OPTIONS"].includes(event.method) && origin) {
        let host: string;
        try {
          host = new URL(origin).host;
        } catch {
          fail("Invalid origin.", 403);
        }
        if (
          host !== getHeader(event, "host") &&
          host !== getHeader(event, "x-forwarded-host")
        )
          fail("Request origin does not match.", 403);
      }
      if (role && !event.context.user) fail("Please sign in to continue.", 401);
      if (role === "admin" && event.context.user?.role !== "admin")
        fail("Admin access required.", 403);
      if (role && role !== "admin" && role !== "user")
        requirePermission(event, role);
      return await handler(event);
    } catch (error) {
      const problem = error as Error & { status?: number; statusCode?: number };
      const status = problem.status ?? problem.statusCode ?? 500;
      if (status >= 500) console.error(problem);
      const message =
        status < 500 || status === 503
          ? problem.message
          : "Something went wrong. Please try again.";
      try {
        await auditFailure(
          event,
          status,
          status < 500 ? message : "Service unavailable.",
        );
      } catch {
        console.error("Failed to persist operator failure audit.");
      }
      setResponseStatus(event, status);
      return {
        error: message,
      };
    }
  });
}

export async function readJson<T>(event: H3Event): Promise<T> {
  // Bound the stream as well as Content-Length; chunked requests have no declared size.
  const declared = Number(getHeader(event, "content-length") || 0);
  if (declared > 16384) fail("request entity too large", 413);
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of event.node.req.iterator({
    destroyOnReturn: false,
  })) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 16384) {
      event.node.req.resume();
      fail("request entity too large", 413);
    }
    chunks.push(buffer);
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    fail("Invalid JSON.", 400);
  }
  if (!value || typeof value !== "object" || Array.isArray(value))
    fail("Expected a JSON object.");
  return value as T;
}
