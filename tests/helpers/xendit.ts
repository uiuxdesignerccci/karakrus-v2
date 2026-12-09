import { createServer } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import type {
  XenditSession,
  XenditPayment,
} from "../../server/utils/xendit.ts";

export async function startXenditMock() {
  const sessions = new Map<string, XenditSession>();
  const payments = new Map<string, XenditPayment>();
  const requests: Record<string, unknown>[] = [];
  const cancellations: string[] = [];
  const control: {
    result: "ok" | "reject" | "unknown" | "unsafe-url";
    cancelResult?: "reject" | "unknown" | "disconnect" | "timeout";
    sessionReadFailure?: boolean;
    onCancel?: (session: XenditSession) => Promise<void>;
    onCreate?: (session: XenditSession) => Promise<void>;
  } = { result: "ok" };
  const server = createServer(async (request, response) => {
    response.setHeader("Content-Type", "application/json");
    if (
      request.headers.authorization !==
      "Basic " + Buffer.from("xnd_development_test:").toString("base64")
    ) {
      response.writeHead(401).end("{}");
      return;
    }
    const cancel = request.url?.match(/^\/sessions\/([^/]+)\/cancel$/);
    if (request.method === "POST" && cancel) {
      const session = sessions.get(cancel[1]!);
      cancellations.push(cancel[1]!);
      if (!session) {
        response.writeHead(404).end("{}");
        return;
      }
      const result = control.cancelResult;
      control.cancelResult = undefined;
      if (control.onCancel) await control.onCancel(session);
      if (result === "reject") {
        response.writeHead(503).end("{}");
        return;
      }
      if (session.status !== "ACTIVE") {
        response.writeHead(422).end("{}");
        return;
      }
      session.status = "CANCELED";
      if (result === "unknown") {
        response.writeHead(503).end("{}");
        return;
      }
      if (result === "disconnect") {
        response.destroy();
        return;
      }
      if (result === "timeout") {
        setTimeout(() => response.end(JSON.stringify(session)), 11000);
        return;
      }
      response.end(JSON.stringify(session));
      return;
    }
    if (request.method === "POST" && request.url === "/sessions") {
      let raw = "";
      for await (const chunk of request) raw += chunk;
      const body = JSON.parse(raw);
      requests.push(body);
      const result = control.result;
      control.result = "ok";
      if (result === "reject") {
        response.writeHead(400).end("{}");
        return;
      }
      const id = "ps-" + randomBytes(12).toString("hex");
      const session: XenditSession = {
        payment_session_id: id,
        reference_id: body.reference_id,
        business_id: "test-merchant",
        country: body.country,
        currency: body.currency,
        amount: body.amount,
        session_type: body.session_type,
        mode: body.mode,
        capture_method: body.capture_method,
        status: "ACTIVE",
        expires_at: body.expires_at,
        payment_link_url:
          result === "unsafe-url"
            ? "https://example.org/steal"
            : `https://checkout-staging.xendit.co/sessions/${id}`,
      };
      sessions.set(id, session);
      if (control.onCreate) await control.onCreate(session);
      if (result === "unknown") {
        response.writeHead(503).end("{}");
        return;
      }
      response.end(JSON.stringify(session));
      return;
    }
    if (
      request.url?.startsWith("/v3/") &&
      request.headers["api-version"] !== "2024-11-11"
    ) {
      response.writeHead(400).end("{}");
      return;
    }
    const session = request.url?.match(/^\/sessions\/([^/]+)$/);
    if (session && control.sessionReadFailure) {
      response.writeHead(503).end("{}");
      return;
    }
    const payment = request.url?.match(/^\/v3\/payments\/([^/]+)$/);
    const value = session
      ? sessions.get(session[1]!)
      : payment
        ? payments.get(payment[1]!)
        : undefined;
    response.writeHead(value ? 200 : 404).end(JSON.stringify(value || {}));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Mock provider failed to start.");
  function complete(
    session: XenditSession,
    overrides: Partial<XenditPayment> = {},
  ) {
    const id = "py-" + randomUUID();
    const payment: XenditPayment = {
      payment_id: id,
      business_id: "test-merchant",
      reference_id: session.reference_id,
      payment_request_id: "pr-" + randomUUID(),
      country: "PH",
      currency: "PHP",
      request_amount: session.amount,
      capture_method: "AUTOMATIC",
      channel_code: "GCASH",
      status: "SUCCEEDED",
      captures: [
        { capture_id: "cptr-" + randomUUID(), capture_amount: session.amount },
      ],
      ...overrides,
    };
    session.status = "COMPLETED";
    session.payment_id = payment.payment_id;
    session.payment_request_id = payment.payment_request_id;
    payments.set(payment.payment_id, payment);
    return payment;
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    sessions,
    payments,
    requests,
    cancellations,
    control,
    complete,
    env: {
      XENDIT_PURCHASES_ENABLED: "true",
      XENDIT_MODE: "test",
      CREDIT_WALLET_MODE: "demo",
      XENDIT_SECRET_KEY: "xnd_development_test",
      XENDIT_WEBHOOK_TOKEN: "test-callback-token",
      XENDIT_BUSINESS_ID: "test-merchant",
      XENDIT_RETURN_ORIGIN: "https://kara.test",
      XENDIT_BUNDLE_FEES: JSON.stringify(
        Object.fromEntries(
          [100, 500, 1000, 5000, 10000, 50000].map((n) => [n, "25.00"]),
        ),
      ),
      XENDIT_CHANNELS: JSON.stringify([
        { code: "GCASH", min: 100, max: 10000000, customerFeeAllowed: true },
      ]),
      XENDIT_TEST_API_URL: `http://127.0.0.1:${address.port}`,
    },
    stop: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}
