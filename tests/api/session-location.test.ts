import { test } from "node:test";
import assert from "node:assert/strict";
import { BlockList } from "node:net";
import {
  lookupSessionLocation,
  sessionIP,
} from "../../server/utils/sessionLocation.ts";

test("session location ignores spoofed forwarded headers and walks only trusted proxies", () => {
  assert.equal(sessionIP("127.0.0.1", "8.8.8.8"), "127.0.0.1");
  assert.equal(sessionIP("::ffff:127.0.0.1", "8.8.8.8"), "127.0.0.1");
  const trusted = new BlockList();
  trusted.addSubnet("10.0.0.0", 8);
  assert.equal(
    sessionIP("10.0.0.2", "1.1.1.1, 8.8.8.8, 10.0.0.3", trusted),
    "8.8.8.8",
  );
  assert.equal(sessionIP("10.0.0.2", "8.8.8.8, attacker", trusted), null);
  assert.equal(sessionIP("invalid", "8.8.8.8", trusted), null);
});
test("private, local and reserved addresses never leave the server", async () => {
  const request = (() => {
    throw new Error("Must not call provider for local addresses");
  }) as typeof fetch;
  for (const ip of [
    "127.0.0.1",
    "::ffff:127.0.0.1",
    "::ffff:c0a8:101",
    "10.2.3.4",
    "172.18.0.1",
    "192.168.1.2",
    "100.64.1.1",
    "169.254.1.1",
    "::1",
    "fd00::1",
    "fe80::1",
    "2001:db8::1",
  ])
    assert.equal(await lookupSessionLocation(ip, request), "Local network");
  assert.equal(await lookupSessionLocation(null, request), null);
  assert.equal(
    await lookupSessionLocation("https://localhost/", request),
    null,
  );
});
test("public location is bounded, approximate, and lookup failures never block a sign-in", async () => {
  const calls: string[] = [];
  const request = (async (input, options) => {
    calls.push(String(input));
    assert.equal(options?.redirect, "error");
    assert.ok(options?.signal);
    return Response.json({
      city: "Makati",
      region: "Metro Manila",
      country_name: "Philippines",
      latitude: 14.5,
      ip: "8.8.8.8",
    });
  }) as typeof fetch;
  assert.equal(
    await lookupSessionLocation("8.8.8.8", request),
    "Makati, Metro Manila, Philippines",
  );
  assert.deepEqual(calls, ["https://ipapi.co/8.8.8.8/json/"]);
  for (const response of [
    new Response("", { status: 429 }),
    Response.json({ error: true }),
    new Response("invalid JSON"),
    Response.json({ city: 12 }),
  ]) {
    assert.equal(
      await lookupSessionLocation(
        "8.8.8.8",
        (async () => response) as typeof fetch,
      ),
      null,
    );
  }
  assert.equal(
    await lookupSessionLocation("8.8.8.8", (async () => {
      throw new Error("Timeout");
    }) as typeof fetch),
    null,
  );
  const long = await lookupSessionLocation("8.8.8.8", (async () =>
    Response.json({
      city: "a".repeat(1000),
      region: "a".repeat(1000),
      country_name: "Country",
    })) as typeof fetch);
  assert.equal(long, "a".repeat(80) + ", Country");
});

test("invalid trusted proxy prefixes fail closed", async () => {
  const previous = process.env.SESSION_TRUSTED_PROXIES;
  try {
    process.env.SESSION_TRUSTED_PROXIES = "127.0.0.1/";
    await assert.rejects(
      import(
        new URL(
          "../../server/utils/sessionLocation.ts?invalid-prefix",
          import.meta.url,
        ).href
      ),
      /SESSION_TRUSTED_PROXIES must contain/,
    );
  } finally {
    if (previous === undefined) delete process.env.SESSION_TRUSTED_PROXIES;
    else process.env.SESSION_TRUSTED_PROXIES = previous;
  }
});
