import type {
  StaffStreamSettings,
  StreamInput,
  StreamSettings,
} from "../../shared/types/game";
import { fail } from "./errors";

function httpsUrl(value: unknown, label: string) {
  if (typeof value !== "string" || value.length > 2048)
    fail(`Invalid ${label}.`);
  if (!value) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.hash)
      fail(`Use an HTTPS ${label} without embedded credentials or a fragment.`);
    return url.href;
  } catch {
    fail(`Use a valid HTTPS ${label}.`);
  }
}

export function validateStream(body: StreamInput): StreamSettings {
  if (!body || !["off", "srs"].includes(body.stream_provider))
    fail("Choose Off or SRS for the live stream.");
  const url = httpsUrl(body.srs_whep_url, "WHEP playback URL");
  if (body.stream_provider === "srs" && !url)
    fail("Configure an HTTPS WHEP URL before activating the live stream.");
  return { stream_provider: body.stream_provider, srs_whep_url: url };
}

export function validateStaffStream(
  body: StaffStreamSettings,
): StaffStreamSettings {
  if (!body || !["off", "srs"].includes(body.staff_stream_provider))
    fail("Choose Off or SRS for the staff stream.");
  const url = httpsUrl(body.staff_srs_whep_url, "staff WHEP playback URL");
  if (body.staff_stream_provider === "srs" && !url)
    fail("Configure an HTTPS WHEP URL before activating the staff stream.");
  return {
    staff_stream_provider: body.staff_stream_provider,
    staff_srs_whep_url: url,
  };
}
