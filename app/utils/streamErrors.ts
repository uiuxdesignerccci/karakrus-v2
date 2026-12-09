export function streamRequestError(status?: number) {
  if (typeof navigator !== "undefined" && !navigator.onLine)
    return "You appear to be offline. Check your connection and retry.";
  if (status === 404 || status === 410)
    return "The stream is unavailable. The host may not be broadcasting yet.";
  if (status === 401 || status === 403)
    return "The streaming service denied playback access. Ask the host to check the playback URL.";
  if (status && status >= 500)
    return "The streaming service returned an error. Please retry shortly.";
  return "Could not connect to the stream. Check your connection or ask the host to check the streaming service and cross-origin settings.";
}
