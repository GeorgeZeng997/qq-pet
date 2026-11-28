/**
 * Normalizes a user-typed domain or URL into a canonical WebSocket endpoint.
 * Examples:
 *   "pet.example.com"          -> "wss://pet.example.com/ws"
 *   "https://pet.example.com"  -> "wss://pet.example.com/ws"
 *   "wss://pet.example.com/ws" -> "wss://pet.example.com/ws"
 *   "127.0.0.1:18195"              -> "ws://127.0.0.1:18195/ws"
 */
export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  let candidate = trimmed;
  if (/^https:\/\//i.test(candidate)) {
    candidate = candidate.replace(/^https:\/\//i, 'wss://');
  } else if (/^http:\/\//i.test(candidate)) {
    candidate = candidate.replace(/^http:\/\//i, 'ws://');
  } else if (!/^wss?:\/\//i.test(candidate)) {
    const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(candidate);
    candidate = `${isLocal ? 'ws' : 'wss'}://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    const trimmedPath = parsed.pathname.replace(/\/+$/, '');
    parsed.pathname = trimmedPath || '/ws';
    return parsed.toString();
  } catch {
    return candidate;
  }
}

export function extractDisplayDomain(serverUrl: string): string {
  const trimmed = serverUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.pathname === '/ws' || parsed.pathname === '/') {
      return parsed.host;
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}
