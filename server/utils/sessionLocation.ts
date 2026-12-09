import { BlockList, isIP } from "node:net";
import { getHeader, type H3Event } from "h3";

function normalize(address: string) {
  const ip = address.trim().toLowerCase();
  return ip.startsWith("::ffff:") && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip;
}
function proxyList(value: string) {
  const list = new BlockList();
  for (const entry of value
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)) {
    const [address, prefix] = entry.split("/");
    const ip = normalize(address!);
    const version = isIP(ip);
    const bits =
      prefix === undefined ? (version === 4 ? 32 : 128) : Number(prefix);
    if (
      !version ||
      (prefix !== undefined && !/^\d+$/.test(prefix)) ||
      !Number.isInteger(bits) ||
      bits < 0 ||
      bits > (version === 4 ? 32 : 128)
    )
      throw new Error(
        "SESSION_TRUSTED_PROXIES must contain valid IP addresses or CIDR ranges.",
      );
    list.addSubnet(ip, bits, version === 4 ? "ipv4" : "ipv6");
  }
  return list;
}
const trusted = proxyList(process.env.SESSION_TRUSTED_PROXIES || "");
const privateNetworks = proxyList(
  "0.0.0.0/8,10.0.0.0/8,100.64.0.0/10,127.0.0.0/8,169.254.0.0/16,172.16.0.0/12,192.0.0.0/24,192.0.2.0/24,192.168.0.0/16,198.18.0.0/15,198.51.100.0/24,203.0.113.0/24,224.0.0.0/4,240.0.0.0/4,::/96,::1/128,fc00::/7,fe80::/10,ff00::/8,2001:db8::/32",
);
function contains(list: BlockList, ip: string) {
  return !!isIP(ip) && list.check(ip, isIP(ip) === 4 ? "ipv4" : "ipv6");
}
export function sessionIP(peer: string, forwarded = "", proxies = trusted) {
  let ip = normalize(peer);
  if (!isIP(ip)) return null;
  const chain =
    forwarded.length <= 2048 ? forwarded.split(",").map(normalize) : [];
  while (chain.length && contains(proxies, ip)) {
    const next = chain.pop()!;
    if (!isIP(next)) return null;
    ip = next;
  }
  return ip;
}
export async function lookupSessionLocation(
  ip: string | null,
  request: typeof fetch = fetch,
): Promise<string | null> {
  if (!ip || !isIP(ip)) return null;
  if (contains(privateNetworks, ip)) return "Local network";
  try {
    const response = await request(
      `https://ipapi.co/${encodeURIComponent(ip)}/json/`,
      {
        signal: AbortSignal.timeout(1500),
        redirect: "error",
        headers: { "User-Agent": "KaraKrus-session-location" },
      },
    );
    if (!response.ok) return null;
    const data = (await response.json()) as Record<string, unknown>;
    if (data.error) return null;
    const parts = [data.city, data.region, data.country_name]
      .filter(
        (part): part is string =>
          typeof part === "string" && part.trim().length > 0,
      )
      .map((part) => part.trim().slice(0, 80));
    return [...new Set(parts)].join(", ") || null;
  } catch {
    return null;
  }
}
export function getSessionLocation(event: H3Event) {
  return lookupSessionLocation(
    sessionIP(
      event.node.req.socket.remoteAddress || "",
      getHeader(event, "x-forwarded-for") || "",
    ),
  );
}
