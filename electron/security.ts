import fs from 'node:fs';
import path from 'node:path';
import {
  AccessoryId,
  AIChatRequest,
  AppState,
  FeedGiftPayload,
  PetActivity,
  PetStats,
  SocialConfig,
} from './types';

export type WindowMode = 'compact' | 'visitor' | 'expanded' | 'expanded-visitor';

export const WINDOW_MODES: ReadonlySet<WindowMode> = new Set([
  'compact',
  'visitor',
  'expanded',
  'expanded-visitor',
]);

export const VALID_ACCESSORIES: ReadonlySet<AccessoryId> = new Set([
  'crown',
  'gradcap',
  'sunglasses',
  'santa',
  'halo',
]);

export const VALID_ACTIVITIES: ReadonlySet<PetActivity> = new Set([
  'idle',
  'eating',
  'bathing',
  'working',
  'studying',
  'sleeping',
  'playing',
  'pomodoro',
]);

export const PET_ID_REGEX = /^[a-f0-9]{16}$/;
export const MAX_SWF_BYTES = 25 * 1024 * 1024; // 25 MiB
const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

/**
 * Validates that an external URL uses http: or https: without embedded credentials
 * or control characters (prevents protocol injection via shell.openExternal).
 */
export function isSafeExternalUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || CONTROL_CHAR_REGEX.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (!parsed.hostname) return false;
    if (parsed.username || parsed.password) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates WebSocket relay URLs (strictly ws: or wss: with valid host).
 */
export function isAllowedRelayUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512 || CONTROL_CHAR_REGEX.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'wss:' && parsed.protocol !== 'ws:') return false;
    if (!parsed.hostname) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates OpenAI-compatible AI endpoint base URLs (strictly http: or https:).
 */
export function isAllowedAiBaseUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512 || CONTROL_CHAR_REGEX.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (!parsed.hostname) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks whether an IPC sender frame URL comes from our own bundled file:// app
 * or the configured Vite dev server origin.
 */
export function isTrustedIpcUrl(frameUrl: unknown, devServerUrl?: string): boolean {
  if (typeof frameUrl !== 'string' || !frameUrl) return false;
  try {
    const parsed = new URL(frameUrl);
    if (devServerUrl) {
      const devOrigin = new URL(devServerUrl).origin;
      if (parsed.origin === devOrigin) return true;
    }
    return parsed.protocol === 'file:';
  } catch {
    return false;
  }
}

/**
 * Builds the HTTP header Content-Security-Policy for the Electron renderer.
 * Renderer runs all AI and E2EE networking through main-process IPC, so production
 * connect-src is restricted strictly to 'self' data: blob: (blocking data exfiltration).
 */
export function buildCspHeader(devServerUrl?: string): string {
  if (devServerUrl) {
    try {
      const parsed = new URL(devServerUrl);
      const httpOrigin = parsed.origin;
      const wsOrigin = `${parsed.protocol === 'https:' ? 'wss:' : 'ws:'}//${parsed.host}`;
      return [
        "default-src 'self'",
        `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' ${httpOrigin}`,
        "style-src 'self' 'unsafe-inline'",
        `img-src 'self' data: blob: ${httpOrigin}`,
        `media-src 'self' data: blob: ${httpOrigin}`,
        `connect-src 'self' data: blob: ${httpOrigin} ${wsOrigin}`,
        "font-src 'self' data:",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join('; ');
    } catch {
      // Fall through to strict production CSP
    }
  }

  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "connect-src 'self' data: blob:",
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/**
 * Checks standard SWF magic headers:
 *   FWS (uncompressed), CWS (zlib compressed), ZWS (LZMA compressed).
 */
export function hasValidSwfMagic(buf: Uint8Array): boolean {
  if (buf.length < 8) return false;
  const b0 = buf[0];
  const b1 = buf[1];
  const b2 = buf[2];
  // 'W' = 0x57, 'S' = 0x53; 'F' = 0x46, 'C' = 0x43, 'Z' = 0x5a
  return b1 === 0x57 && b2 === 0x53 && (b0 === 0x46 || b0 === 0x43 || b0 === 0x5a);
}

export function validateSwfFilePath(filePath: unknown): string | null {
  if (typeof filePath !== 'string') return null;
  const trimmed = filePath.trim();
  if (!trimmed || trimmed.length > 1024 || trimmed.includes('\0')) return null;
  const resolved = path.resolve(trimmed);
  if (path.extname(resolved).toLowerCase() !== '.swf') return null;
  return resolved;
}

/**
 * Reads a local .swf file safely:
 *  - Requires .swf extension and regular file
 *  - Enforces MAX_SWF_BYTES size limit
 *  - Verifies SWF magic bytes (FWS/CWS/ZWS) so non-SWF files cannot be read even if renamed
 */
export function readValidatedSwfFile(filePath: unknown): Buffer | null {
  const resolved = validateSwfFilePath(filePath);
  if (!resolved) return null;
  try {
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) return null;
    if (stat.size < 8 || stat.size > MAX_SWF_BYTES) return null;
    const data = fs.readFileSync(resolved);
    if (!hasValidSwfMagic(data)) return null;
    return data;
  } catch {
    return null;
  }
}

export function isValidWindowMode(mode: unknown): mode is WindowMode {
  return typeof mode === 'string' && WINDOW_MODES.has(mode as WindowMode);
}

export function validatePetId(id: unknown): string | null {
  if (typeof id !== 'string') return null;
  const trimmed = id.trim();
  return PET_ID_REGEX.test(trimmed) ? trimmed : null;
}

export function validateDeltaPair(
  payload: unknown,
  maxAbs = 4000
): { dx: number; dy: number } | null {
  if (!isPlainObject(payload)) return null;
  const dx = Number(payload.dx);
  const dy = Number(payload.dy);
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  return {
    dx: Math.max(-maxAbs, Math.min(maxAbs, dx)),
    dy: Math.max(-maxAbs, Math.min(maxAbs, dy)),
  };
}

export function validateCoordinatePair(
  payload: unknown,
  maxAbs = 32768
): { x: number; y: number } | null {
  if (!isPlainObject(payload)) return null;
  const x = Number(payload.x);
  const y = Number(payload.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (Math.abs(x) > maxAbs || Math.abs(y) > maxAbs) return null;
  return { x, y };
}

function clampOptionalGiftStat(val: unknown): number | undefined {
  if (val === undefined || val === null) return undefined;
  const n = Number(val);
  if (!Number.isFinite(n)) return undefined;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function validateFeedGiftPayload(gift: unknown): FeedGiftPayload | null {
  if (!isPlainObject(gift)) return null;
  const itemId = typeof gift.itemId === 'string' ? gift.itemId.trim().slice(0, 32) : '';
  const itemName = typeof gift.itemName === 'string' ? gift.itemName.trim().slice(0, 40) : '';
  const itemEmoji = typeof gift.itemEmoji === 'string' ? gift.itemEmoji.trim().slice(0, 8) : '';
  if (!itemId || !itemName) return null;

  const hungerRaw = Number(gift.hunger);
  const moodRaw = Number(gift.mood);
  const hunger = Number.isFinite(hungerRaw) ? Math.max(0, Math.min(100, Math.round(hungerRaw))) : 15;
  const mood = Number.isFinite(moodRaw) ? Math.max(0, Math.min(100, Math.round(moodRaw))) : 8;

  const sanitized: FeedGiftPayload = {
    itemId,
    itemName,
    itemEmoji: itemEmoji || '🎁',
    hunger,
    mood,
  };

  const energy = clampOptionalGiftStat(gift.energy);
  const cleanliness = clampOptionalGiftStat(gift.cleanliness);
  const health = clampOptionalGiftStat(gift.health);
  if (energy !== undefined) sanitized.energy = energy;
  if (cleanliness !== undefined) sanitized.cleanliness = cleanliness;
  if (health !== undefined) sanitized.health = health;

  return sanitized;
}

export function validateSendTextPayload(
  payload: unknown
): { targetPetId: string; text: string } | null {
  if (!isPlainObject(payload)) return null;
  const targetPetId = validatePetId(payload.targetPetId);
  if (!targetPetId || typeof payload.text !== 'string') return null;
  return { targetPetId, text: payload.text.slice(0, 500) };
}

export function validateSocialConfig(config: unknown): SocialConfig | null {
  if (!isPlainObject(config)) return null;
  if (typeof config.serverUrl !== 'string' || typeof config.passphrase !== 'string') return null;
  return {
    serverUrl: config.serverUrl.trim().slice(0, 512),
    passphrase: config.passphrase.slice(0, 256),
    autoConnect: Boolean(config.autoConnect),
    bubbleNotify: Boolean(config.bubbleNotify),
  };
}

export function isValidPetStatsObject(pet: unknown): pet is PetStats {
  if (!isPlainObject(pet)) return false;
  return (
    typeof pet.name === 'string' &&
    (pet.gender === 'boy' || pet.gender === 'girl') &&
    typeof pet.level === 'number' &&
    Number.isFinite(pet.level) &&
    typeof pet.activity === 'string' &&
    VALID_ACTIVITIES.has(pet.activity as PetActivity)
  );
}

export function isValidAppStatePayload(state: unknown): state is AppState {
  if (!isPlainObject(state)) return false;
  return (
    isValidPetStatsObject(state.pet) &&
    isPlainObject(state.ai) &&
    isPlainObject(state.social) &&
    Array.isArray(state.chatHistory) &&
    Array.isArray(state.diary) &&
    Array.isArray(state.swfLibrary)
  );
}

export function validateAiChatRequest(req: unknown): AIChatRequest | null {
  if (!isPlainObject(req)) return null;
  if (!isValidPetStatsObject(req.pet) || !isPlainObject(req.ai) || !Array.isArray(req.history)) {
    return null;
  }
  if (typeof req.userMessage !== 'string') return null;

  const ai = req.ai;
  if (
    typeof ai.baseUrl !== 'string' ||
    typeof ai.apiKey !== 'string' ||
    typeof ai.model !== 'string' ||
    typeof ai.persona !== 'string'
  ) {
    return null;
  }

  const safeHistory = req.history
    .filter(
      (m): m is { id: string; role: 'user' | 'assistant'; content: string; timestamp: number } =>
        isPlainObject(m) &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string'
    )
    .slice(-20)
    .map((m) => ({
      id: typeof m.id === 'string' ? m.id.slice(0, 64) : '',
      role: m.role,
      content: m.content.slice(0, 2000),
      timestamp: typeof m.timestamp === 'number' && Number.isFinite(m.timestamp) ? m.timestamp : 0,
    }));

  return {
    userMessage: req.userMessage.slice(0, 2000),
    pet: req.pet,
    ai: {
      enabled: Boolean(ai.enabled),
      baseUrl: ai.baseUrl.trim().slice(0, 512),
      apiKey: ai.apiKey.slice(0, 512),
      model: ai.model.trim().slice(0, 128),
      persona: ai.persona.slice(0, 2000),
      proactiveMinutes:
        typeof ai.proactiveMinutes === 'number' && Number.isFinite(ai.proactiveMinutes)
          ? Math.max(0, Math.min(240, ai.proactiveMinutes))
          : 0,
    },
    history: safeHistory,
    proactive: Boolean(req.proactive),
  };
}

/**
 * Strips the Ed25519 private key before sending state to the renderer process.
 * The renderer never needs identityPrivKey; all cryptographic signing stays in main.
 */
export function redactStateForRenderer(state: AppState): AppState {
  if (!state.socialIdentity) return state;
  return {
    ...state,
    socialIdentity: {
      petId: state.socialIdentity.petId,
      identityPubKey: state.socialIdentity.identityPubKey,
      identityPrivKey: '',
    },
  };
}

/**
 * Merges renderer-submitted AppState while unconditionally preserving main-process-owned
 * socialIdentity (Ed25519 private key) and live compactAnchor windowPosition.
 */
export function mergeStatePreservingSecrets(
  incoming: AppState,
  existing: AppState,
  compactAnchor: { x: number; y: number } | null
): AppState {
  return {
    ...incoming,
    socialIdentity: existing.socialIdentity,
    windowPosition: compactAnchor ?? existing.windowPosition,
  };
}
