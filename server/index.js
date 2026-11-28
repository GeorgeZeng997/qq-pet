'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { WebSocketServer, WebSocket } = require('ws');

// --- Key derivation helper (matches Electron client exactly) ---
const KDF_SALT = 'qq-pet-e2ee-v1-salt';
const AUTH_HKDF_INFO = 'qq-pet-server-auth-v1';

function deriveAuthKeyFromPassphrase(passphrase) {
  const normalized = String(passphrase || '').trim();
  const master = crypto.scryptSync(normalized, KDF_SALT, 32, { N: 16384, r: 8, p: 1 });
  return Buffer.from(crypto.hkdfSync('sha256', master, Buffer.alloc(0), AUTH_HKDF_INFO, 32));
}

// CLI utility: node index.js --derive-auth-key "your-passphrase"
if (process.argv.includes('--derive-auth-key')) {
  const idx = process.argv.indexOf('--derive-auth-key');
  const pass = process.argv[idx + 1];
  if (!pass) {
    console.error('Usage: node index.js --derive-auth-key "<passphrase>"');
    process.exit(1);
  }
  console.log(deriveAuthKeyFromPassphrase(pass).toString('hex'));
  process.exit(0);
}

// --- Configuration ---
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 18195);
const WS_PATH = (process.env.WS_PATH || '/ws').replace(/\/+$/, '') || '/';
const TRUST_PROXY = process.env.TRUST_PROXY !== 'false';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const ROSTER_FILE = path.join(DATA_DIR, 'roster.json');
const MAX_PAYLOAD_BYTES = 16 * 1024;
const AUTH_TIMEOUT_MS = 6000;
const HEARTBEAT_INTERVAL_MS = 25000;
const MAX_ROSTER_ENTRIES = 128;
const MAX_AUTH_FAILURE_ENTRIES = 5000;

// Server ONLY needs PET_AUTH_KEY (hex, 64 chars) so the raw passphrase never has to exist on the VPS.
// Fallback to PET_PASSPHRASE is supported for quick local testing.
let SERVER_AUTH_KEY;
if (process.env.PET_AUTH_KEY) {
  SERVER_AUTH_KEY = Buffer.from(process.env.PET_AUTH_KEY.trim(), 'hex');
  if (SERVER_AUTH_KEY.length !== 32) {
    console.error('[fatal] PET_AUTH_KEY must be a 64-character hex string (32 bytes).');
    process.exit(1);
  }
} else if (process.env.PET_PASSPHRASE) {
  SERVER_AUTH_KEY = deriveAuthKeyFromPassphrase(process.env.PET_PASSPHRASE);
} else {
  console.error('[fatal] Missing PET_AUTH_KEY (recommended) or PET_PASSPHRASE environment variable.');
  process.exit(1);
}

// --- Encrypted Roster Persistence (ONLY stores opaque encrypted profiles, NEVER messages) ---
/**
 * @typedef {{
 *   petId: string,
 *   identityPubKey: string,
 *   encryptedProfile: { iv: string, tag: string, data: string },
 *   lastSeenAt: number
 * }} RosterRecord
 */

/** @type {Map<string, RosterRecord>} */
const roster = new Map();
let rosterSaveTimer = null;

function loadRoster() {
  try {
    if (!fs.existsSync(ROSTER_FILE)) return;
    const raw = fs.readFileSync(ROSTER_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (
          entry &&
          typeof entry.petId === 'string' &&
          typeof entry.identityPubKey === 'string' &&
          entry.encryptedProfile &&
          typeof entry.encryptedProfile.iv === 'string' &&
          typeof entry.encryptedProfile.tag === 'string' &&
          typeof entry.encryptedProfile.data === 'string'
        ) {
          roster.set(entry.petId, {
            petId: entry.petId,
            identityPubKey: entry.identityPubKey,
            encryptedProfile: entry.encryptedProfile,
            lastSeenAt: Number(entry.lastSeenAt) || Date.now(),
          });
        }
      }
    }
    console.log(`[roster] Loaded ${roster.size} encrypted roster entries.`);
  } catch (err) {
    console.error('[roster] Failed to load roster file:', err.message);
  }
}

function saveRosterSync() {
  if (rosterSaveTimer) {
    clearTimeout(rosterSaveTimer);
    rosterSaveTimer = null;
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${ROSTER_FILE}.tmp`;
    const list = Array.from(roster.values());
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf-8');
    fs.renameSync(tmp, ROSTER_FILE);
  } catch (err) {
    console.error('[roster] Failed to save roster file:', err.message);
  }
}

function scheduleRosterSave() {
  if (rosterSaveTimer) return;
  rosterSaveTimer = setTimeout(() => {
    rosterSaveTimer = null;
    saveRosterSync();
  }, 1500);
}

// --- Helpers & Crypto Validation ---
function computePetId(identityPubKeyB64) {
  const der = Buffer.from(identityPubKeyB64, 'base64');
  return crypto.createHash('sha256').update(der).digest('hex').slice(0, 16);
}

function verifyIdentityAndEphemeral(petId, identityPubKeyB64, ephemeralPubKeyB64, ephemeralSigB64) {
  try {
    if (typeof petId !== 'string' || !/^[a-f0-9]{16}$/.test(petId)) return false;
    if (typeof identityPubKeyB64 !== 'string' || identityPubKeyB64.length > 256) return false;
    if (typeof ephemeralPubKeyB64 !== 'string' || ephemeralPubKeyB64.length > 256) return false;
    if (typeof ephemeralSigB64 !== 'string' || ephemeralSigB64.length > 256) return false;

    if (computePetId(identityPubKeyB64) !== petId) return false;

    const pubKeyObj = crypto.createPublicKey({
      key: Buffer.from(identityPubKeyB64, 'base64'),
      format: 'der',
      type: 'spki',
    });
    if (pubKeyObj.asymmetricKeyType !== 'ed25519') return false;

    // Validate ephemeral key is valid X25519 SPKI
    const ephKeyObj = crypto.createPublicKey({
      key: Buffer.from(ephemeralPubKeyB64, 'base64'),
      format: 'der',
      type: 'spki',
    });
    if (ephKeyObj.asymmetricKeyType !== 'x25519') return false;

    const sigInput = Buffer.from(`ephemeral|${petId}|${ephemeralPubKeyB64}`, 'utf-8');
    const sigBuf = Buffer.from(ephemeralSigB64, 'base64');
    return crypto.verify(null, sigInput, pubKeyObj, sigBuf);
  } catch {
    return false;
  }
}

function verifyEncryptedProfile(p) {
  return (
    p &&
    typeof p === 'object' &&
    typeof p.iv === 'string' &&
    typeof p.tag === 'string' &&
    typeof p.data === 'string' &&
    p.iv.length <= 40 &&
    p.tag.length <= 40 &&
    p.data.length <= 2048
  );
}

function safeSend(ws, obj) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

// --- Simple per-IP Auth Failure Rate Limiter ---
/** @type {Map<string, { count: number, resetAt: number }>} */
const authFailures = new Map();

function isLoopbackAddress(addr) {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function getClientIp(req) {
  const remoteAddr = req.socket.remoteAddress || 'unknown';
  if (TRUST_PROXY && isLoopbackAddress(remoteAddr)) {
    const cfIp = req.headers['cf-connecting-ip'];
    if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim().slice(0, 64);
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim().slice(0, 64);
  }
  return remoteAddr.slice(0, 64);
}

function pruneAuthFailures(now = Date.now()) {
  for (const [ip, rec] of authFailures.entries()) {
    if (now > rec.resetAt) {
      authFailures.delete(ip);
    }
  }
  while (authFailures.size > MAX_AUTH_FAILURE_ENTRIES) {
    const oldest = authFailures.keys().next().value;
    if (oldest === undefined) break;
    authFailures.delete(oldest);
  }
}

function isIpBlocked(ip) {
  const rec = authFailures.get(ip);
  if (!rec) return false;
  if (Date.now() > rec.resetAt) {
    authFailures.delete(ip);
    return false;
  }
  return rec.count >= 12;
}

function recordAuthFailure(ip) {
  const now = Date.now();
  const rec = authFailures.get(ip);
  if (!rec || now > rec.resetAt) {
    if (authFailures.size >= MAX_AUTH_FAILURE_ENTRIES) {
      pruneAuthFailures(now);
    }
    authFailures.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
  } else {
    rec.count += 1;
  }
}

// --- Active Online Sessions (in-memory only) ---
/**
 * @typedef {{
 *   ws: WebSocket,
 *   petId: string,
 *   identityPubKey: string,
 *   ephemeralPubKey: string,
 *   ephemeralSig: string,
 *   isAlive: boolean,
 *   msgTimestamps: number[]
 * }} OnlineSession
 */

/** @type {Map<string, OnlineSession>} */
const onlineSessions = new Map();

function buildPeerSnapshot(petId) {
  const rec = roster.get(petId);
  if (!rec) return null;
  const sess = onlineSessions.get(petId);
  return {
    petId: rec.petId,
    identityPubKey: rec.identityPubKey,
    encryptedProfile: rec.encryptedProfile,
    lastSeenAt: rec.lastSeenAt,
    online: Boolean(sess),
    ephemeralPubKey: sess ? sess.ephemeralPubKey : null,
    ephemeralSig: sess ? sess.ephemeralSig : null,
  };
}

function buildFullRosterPayload() {
  const peers = [];
  for (const petId of roster.keys()) {
    const snap = buildPeerSnapshot(petId);
    if (snap) peers.push(snap);
  }
  return { type: 'roster', peers };
}

function broadcastPeerUpdate(petId) {
  const peer = buildPeerSnapshot(petId);
  if (!peer) return;
  const payload = JSON.stringify({ type: 'peer_update', peer });
  for (const sess of onlineSessions.values()) {
    if (sess.ws.readyState === WebSocket.OPEN) {
      sess.ws.send(payload);
    }
  }
}

// --- Stealth HTTP Server (Always returns 404 to browser/scanner probes) ---
const server = http.createServer((_req, res) => {
  res.writeHead(404, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end('Not Found');
});

const wss = new WebSocketServer({
  noServer: true,
  maxPayload: MAX_PAYLOAD_BYTES,
});

server.on('upgrade', (req, socket, head) => {
  const urlPath = (req.url || '').split('?')[0].replace(/\/+$/, '') || '/';
  if (urlPath !== WS_PATH) {
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  const ip = getClientIp(req);
  if (isIpBlocked(ip)) {
    socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req, ip);
  });
});

wss.on('connection', (ws, _req, ip) => {
  const nonce = crypto.randomBytes(32).toString('hex');
  let authedSession = null;
  let alive = true;

  ws.on('pong', () => {
    alive = true;
    if (authedSession) authedSession.isAlive = true;
  });

  const authTimer = setTimeout(() => {
    if (!authedSession) {
      ws.close(4001, 'Auth timeout');
    }
  }, AUTH_TIMEOUT_MS);

  // Step 1: Send random challenge nonce
  safeSend(ws, { type: 'challenge', nonce });

  ws.on('message', (rawBuf) => {
    let msg;
    try {
      msg = JSON.parse(rawBuf.toString('utf-8'));
    } catch {
      ws.close(4000, 'Invalid JSON');
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    // --- Unauthenticated state: ONLY accept 'auth' ---
    if (!authedSession) {
      if (msg.type !== 'auth') {
        ws.close(4001, 'Unauthorized');
        return;
      }
      clearTimeout(authTimer);

      const { petId, identityPubKey, ephemeralPubKey, ephemeralSig, encryptedProfile, proof } = msg;

      if (
        typeof proof !== 'string' ||
        !verifyIdentityAndEphemeral(petId, identityPubKey, ephemeralPubKey, ephemeralSig) ||
        !verifyEncryptedProfile(encryptedProfile)
      ) {
        recordAuthFailure(ip);
        safeSend(ws, { type: 'auth_error', reason: 'invalid_payload' });
        ws.close(4003, 'Invalid auth payload');
        return;
      }

      // Verify Challenge-Response HMAC
      const expectedProof = crypto
        .createHmac('sha256', SERVER_AUTH_KEY)
        .update(`${nonce}|${petId}|${identityPubKey}|${ephemeralPubKey}`)
        .digest('hex');

      const proofBuf = Buffer.from(proof, 'hex');
      const expectedBuf = Buffer.from(expectedProof, 'hex');
      if (proofBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(proofBuf, expectedBuf)) {
        recordAuthFailure(ip);
        safeSend(ws, { type: 'auth_error', reason: 'bad_passphrase' });
        ws.close(4003, 'Bad passphrase');
        return;
      }

      // Prevent identity hijacking if petId already exists in roster
      const existing = roster.get(petId);
      if (existing && existing.identityPubKey !== identityPubKey) {
        recordAuthFailure(ip);
        safeSend(ws, { type: 'auth_error', reason: 'identity_mismatch' });
        ws.close(4003, 'Identity mismatch');
        return;
      }

      if (!existing && roster.size >= MAX_ROSTER_ENTRIES) {
        // Evict the oldest offline roster entry so reinstalled friends don't permanently exhaust slots
        let oldestOfflineId = null;
        let oldestSeen = Infinity;
        for (const [id, entry] of roster.entries()) {
          if (!onlineSessions.has(id) && entry.lastSeenAt < oldestSeen) {
            oldestSeen = entry.lastSeenAt;
            oldestOfflineId = id;
          }
        }
        if (oldestOfflineId) {
          roster.delete(oldestOfflineId);
        } else {
          safeSend(ws, { type: 'auth_error', reason: 'roster_full' });
          ws.close(4008, 'Roster full');
          return;
        }
      }

      // Replace previous active socket for the same petId if any
      const prevSession = onlineSessions.get(petId);
      if (prevSession && prevSession.ws !== ws) {
        prevSession.ws.close(4002, 'Replaced by newer session');
        onlineSessions.delete(petId);
      }

      const now = Date.now();
      roster.set(petId, {
        petId,
        identityPubKey,
        encryptedProfile,
        lastSeenAt: now,
      });
      scheduleRosterSave();

      authedSession = {
        ws,
        petId,
        identityPubKey,
        ephemeralPubKey,
        ephemeralSig,
        isAlive: alive,
        msgTimestamps: [],
      };
      onlineSessions.set(petId, authedSession);

      safeSend(ws, { type: 'auth_ok', petId, serverTime: now });
      safeSend(ws, buildFullRosterPayload());
      broadcastPeerUpdate(petId);
      return;
    }

    // --- Authenticated state ---
    // Rate limit: max 25 packets per 10 seconds
    const now = Date.now();
    authedSession.msgTimestamps = authedSession.msgTimestamps.filter((t) => now - t < 10000);
    if (authedSession.msgTimestamps.length >= 25) {
      safeSend(ws, { type: 'error', reason: 'rate_limited' });
      return;
    }
    authedSession.msgTimestamps.push(now);

    if (msg.type === 'profile_update') {
      if (!verifyEncryptedProfile(msg.encryptedProfile)) return;
      const rec = roster.get(authedSession.petId);
      if (rec) {
        rec.encryptedProfile = msg.encryptedProfile;
        rec.lastSeenAt = now;
        scheduleRosterSave();
        broadcastPeerUpdate(authedSession.petId);
      }
      return;
    }

    if (msg.type === 'dm') {
      // Pure 1-to-1 ephemeral blind relay — NEVER stored!
      const { to, toEphemeralPub, msgId, fromEphemeralPub, iv, tag, ciphertext, sig } = msg;
      if (
        typeof to !== 'string' ||
        typeof msgId !== 'string' ||
        typeof fromEphemeralPub !== 'string' ||
        typeof iv !== 'string' ||
        typeof tag !== 'string' ||
        typeof ciphertext !== 'string' ||
        typeof sig !== 'string'
      ) {
        return;
      }

      if (to === authedSession.petId) {
        safeSend(ws, { type: 'ack', msgId, status: 'invalid_target' });
        return;
      }

      const targetSession = onlineSessions.get(to);
      if (!targetSession || targetSession.ws.readyState !== WebSocket.OPEN) {
        // Strictly reject if recipient is offline — ZERO offline storage!
        safeSend(ws, { type: 'ack', msgId, status: 'offline' });
        return;
      }

      // Detect stale recipient ephemeral key before forwarding so sender can re-encrypt cleanly
      if (typeof toEphemeralPub === 'string' && toEphemeralPub !== targetSession.ephemeralPubKey) {
        const latestPeer = buildPeerSnapshot(to);
        if (latestPeer) {
          safeSend(ws, { type: 'peer_update', peer: latestPeer });
        }
        safeSend(ws, { type: 'ack', msgId, status: 'stale_key' });
        return;
      }

      safeSend(targetSession.ws, {
        type: 'dm',
        from: authedSession.petId,
        msgId,
        fromEphemeralPub,
        iv,
        tag,
        ciphertext,
        sig,
      });
      safeSend(ws, { type: 'ack', msgId, status: 'delivered' });
      return;
    }

    if (msg.type === 'ping') {
      safeSend(ws, { type: 'pong', ts: now });
    }
  });

  ws.on('close', () => {
    clearTimeout(authTimer);
    if (authedSession && onlineSessions.get(authedSession.petId) === authedSession) {
      onlineSessions.delete(authedSession.petId);
      const rec = roster.get(authedSession.petId);
      if (rec) {
        rec.lastSeenAt = Date.now();
        scheduleRosterSave();
      }
      broadcastPeerUpdate(authedSession.petId);
    }
  });

  ws.on('error', () => {
    // Handled via close
  });
});

// Heartbeat sweep to clean dead/sleeping clients and expired rate-limit records
const heartbeatTimer = setInterval(() => {
  pruneAuthFailures();
  for (const sess of onlineSessions.values()) {
    if (!sess.isAlive) {
      sess.ws.terminate();
      continue;
    }
    sess.isAlive = false;
    try {
      sess.ws.ping();
    } catch {
      sess.ws.terminate();
    }
  }
}, HEARTBEAT_INTERVAL_MS);

server.on('close', () => {
  clearInterval(heartbeatTimer);
});

let shuttingDown = false;
function handleShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[qq-pet-relay] Received ${signal}, flushing roster and shutting down...`);
  clearInterval(heartbeatTimer);
  for (const sess of onlineSessions.values()) {
    const rec = roster.get(sess.petId);
    if (rec) rec.lastSeenAt = Date.now();
    try {
      sess.ws.close(1001, 'Server restarting');
    } catch {
      // ignore
    }
  }
  saveRosterSync();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('SIGINT', () => handleShutdown('SIGINT'));

loadRoster();
server.listen(PORT, HOST, () => {
  console.log(`[qq-pet-relay] Listening on ${HOST}:${PORT} (WS path: ${WS_PATH}, stealth HTTP 404 enabled)`);
});
