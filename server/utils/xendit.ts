import { creditConfiguration } from "./creditConfig.ts";
import { env } from "node:process";

export interface XenditSession {
  payment_session_id: string;
  reference_id: string;
  business_id: string;
  country: string;
  currency: string;
  amount: number;
  session_type: string;
  mode: string;
  capture_method?: string;
  status: string;
  expires_at: string;
  payment_link_url: string;
  payment_id?: string | null;
  latest_payment_request_id?: string | null;
  payment_request_id?: string | null;
}

export interface XenditPayment {
  payment_id: string;
  business_id: string;
  reference_id: string;
  payment_request_id: string;
  country: string;
  currency: string;
  request_amount: number;
  status: string;
  capture_method: string;
  channel_code: string;
  captures?: { capture_id: string; capture_amount: number }[];
}

export class XenditError extends Error {
  readonly definitive: boolean;
  constructor(definitive: boolean) {
    super("Payment provider could not complete the request.");
    this.definitive = definitive;
  }
}

export async function xendit<T>(path: string, body?: object): Promise<T> {
  const config = creditConfiguration();
  if (!config.credentialsReady) throw new XenditError(true);
  let base = "https://api.xendit.co";
  // Test doubles can only receive development keys in a disposable test process.
  if (
    env.NODE_ENV === "test" &&
    config.mode === "test" &&
    process.env.XENDIT_TEST_API_URL
  ) {
    const url = new URL(process.env.XENDIT_TEST_API_URL);
    if (url.protocol !== "http:" || url.hostname !== "127.0.0.1")
      throw new XenditError(true);
    base = url.origin;
  }
  let response: Response;
  try {
    response = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization:
          "Basic " + Buffer.from(config.secret + ":").toString("base64"),
        "Content-Type": "application/json",
        ...(path.startsWith("/v3/") ? { "api-version": "2024-11-11" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
  } catch {
    throw new XenditError(false);
  }
  if (!response.ok)
    throw new XenditError(
      response.status >= 400 &&
        response.status < 500 &&
        response.status !== 408,
    );
  try {
    return (await response.json()) as T;
  } catch {
    throw new XenditError(false);
  }
}

export function checkoutUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    if (
      url.protocol === "https:" &&
      !url.port &&
      (url.hostname === "xen.to" ||
        url.hostname === "dev.xen.to" ||
        url.hostname === "xendit.co" ||
        url.hostname.endsWith(".xendit.co"))
    )
      return url.href;
  } catch {
    /* Never redirect to an untrusted provider response. */
  }
  return null;
}
