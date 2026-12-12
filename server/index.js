'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { WebSocketServer, WebSocket } = require('ws');

// --- Key derivation helper (matches Electron client exactly) ---
const KDF_SALT = 'qq-pet-e2ee-v1-salt';
const AUTH_HKDF_INFO = 'qq-pet-server-auth-v1';

const PET_ID_REGEX = /^[a-f0-9]{16}$/;
const HEX_64_REGEX = /^[a-f0-9]{64}$/i;
const BASE64_REGEX = /^[A-Za-z0-9+/]+=*$/;

function deriveAuthKeyFromPassphrase(passphrase) {
  const normalized = String(passphrase || '').trim();
  const master = crypto.scryptSync(normalized, KDF_SALT, 32, { N: 16384, r: 8, p: 1 });
  try {
    return Buffer.from(crypto.hkdfSync('sha256', master, Buffer.alloc(0), AUTH_HKDF_INFO, 32));
  } finally {
    master.fill(0);
  }
}

function computePetId(identityPubKeyB64) {
  const der = Buffer.from(identityPubKeyB64, 'base64');
  return crypto.createHash('sha256').update(der).digest('hex').slice(0, 16);
}

function isValidHexProof(proof) {
  return typeof proof === 'string' && HEX_64_REGEX.test(proof);
}

function isValidBase64(str, maxLen) {
  return (
    typeof str === 'string' &&
    str.length > 0 &&
    str.length <= maxLen &&
    BASE64_REGEX.test(str)
  );
}

function verifyIdentityAndEphemeral(petId, identityPubKeyB64, ephemeralPubKeyB64, ephemeralSigB64) {
  try {
    if (typeof petId !== 'string' || !PET_ID_REGEX.test(petId)) return false;
    if (!isValidBase64(identityPubKeyB64, 256)) return false;
    if (!isValidBase64(ephemeralPubKeyB64, 256)) return false;
    if (!isValidBase64(ephemeralSigB64, 256)) return false;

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
  if (!p || typeof p !== 'object' || Array.isArray(p)) return false;
  if (!isValidBase64(p.iv, 40) || !isValidBase64(p.tag, 40) || !isValidBase64(p.data, 2048)) {
    return false;
  }
  const ivBuf = Buffer.from(p.iv, 'base64');
  const tagBuf = Buffer.from(p.tag, 'base64');
  return ivBuf.length === 12 && tagBuf.length === 16;
}

function sanitizeEncryptedProfile(p) {
  if (!verifyEncryptedProfile(p)) return null;
  return {
    iv: p.iv,
    tag: p.tag,
    data: p.data,
  };
}

function isLoopbackAddress(addr) {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function safeSend(ws, obj) {
  if (ws.readyState !== WebSocket.OPEN) return false;
  try {
    ws.send(JSON.stringify(obj), (err) => {
      if (err) {
        // Closed/errored sockets are cleaned up by the close handler
      }
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Creates a stealth zero-message-storage E2EE WebSocket relay server.
 */
function createRelayServer(options = {}) {
  const host = options.host ?? process.env.HOST ?? '127.0.0.1';
  const port = options.port !== undefined ? Number(options.port) : Number(process.env.PORT || 18195);
  const wsPath = ((options.wsPath ?? process.env.WS_PATH ?? '/ws').replace(/\/+$/, '')) || '/';
  const trustProxy =
    options.trustProxy !== undefined ? Boolean(options.trustProxy) : process.env.TRUST_PROXY !== 'false';
  const dataDir = options.dataDir ?? process.env.DATA_DIR ?? path.join(__dirname, 'data');
  const rosterFile = path.join(dataDir, 'roster.json');
  const persistRoster = options.persistRoster !== false;
  const silent = Boolean(options.silent);

  const maxPayloadBytes = options.maxPayloadBytes ?? 16 * 1024;
  const authTimeoutMs = options.authTimeoutMs ?? 6000;
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 25000;
  const maxRosterEntries = options.maxRosterEntries ?? 128;
  const maxAuthFailureEntries = options.maxAuthFailureEntries ?? 5000;
  const authFailureBlockThreshold = options.authFailureBlockThreshold ?? 12;
  const authFailureWindowMs = options.authFailureWindowMs ?? 10 * 60 * 1000;
  const maxConnectionsPerIp = options.maxConnectionsPerIp ?? 10;
  const maxTotalConnections = options.maxTotalConnections ?? 256;
  const sessionRateLimitMax = options.sessionRateLimitMax ?? 25;
  const sessionRateLimitWindowMs = options.sessionRateLimitWindowMs ?? 10000;
  const rosterTtlMs =
    options.rosterTtlMs !== undefined
      ? Number(options.rosterTtlMs)
      : Number(process.env.ROSTER_TTL_MS || 90 * 24 * 60 * 60 * 1000);

  let serverAuthKey = options.authKey;
  if (!serverAuthKey) {
    if (options.passphrase) {
      serverAuthKey = deriveAuthKeyFromPassphrase(options.passphrase);
    } else if (process.env.PET_AUTH_KEY) {
      const hex = process.env.PET_AUTH_KEY.trim();
      if (!HEX_64_REGEX.test(hex)) {
        throw new Error('PET_AUTH_KEY must be a 64-character hex string (32 bytes).');
      }
      serverAuthKey = Buffer.from(hex, 'hex');
    } else if (process.env.PET_PASSPHRASE) {
      serverAuthKey = deriveAuthKeyFromPassphrase(process.env.PET_PASSPHRASE);
    } else {
      throw new Error('Missing PET_AUTH_KEY (recommended) or PET_PASSPHRASE environment variable.');
    }
  }
  if (!Buffer.isBuffer(serverAuthKey) || serverAuthKey.length !== 32) {
    throw new Error('authKey must be a 32-byte Buffer.');
  }

  const log = (...args) => {
    if (!silent) console.log(...args);
  };
  const logError = (...args) => {
    if (!silent) console.error(...args);
  };

  /** @type {Map<string, { petId: string, identityPubKey: string, encryptedProfile: { iv: string, tag: string, data: string }, lastSeenAt: number }>} */
  const roster = new Map();
  let rosterSaveTimer = null;

  /** @type {Map<string, { count: number, resetAt: number }>} */
  const authFailures = new Map();

  /** @type {Map<string, number>} */
  const connectionsByIp = new Map();
  let totalConnections = 0;

  /** @type {Map<string, { ws: WebSocket, petId: string, identityPubKey: string, ephemeralPubKey: string, ephemeralSig: string, isAlive: boolean, msgTimestamps: number[] }>} */
  const onlineSessions = new Map();

  function loadRoster() {
    if (!persistRoster) return;
    try {
      if (!fs.existsSync(rosterFile)) return;
      const raw = fs.readFileSync(rosterFile, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          if (
            entry &&
            typeof entry.petId === 'string' &&
            PET_ID_REGEX.test(entry.petId) &&
            typeof entry.identityPubKey === 'string' &&
            computePetId(entry.identityPubKey) === entry.petId
          ) {
            const cleanProfile = sanitizeEncryptedProfile(entry.encryptedProfile);
            if (!cleanProfile) continue;
            roster.set(entry.petId, {
              petId: entry.petId,
              identityPubKey: entry.identityPubKey,
              encryptedProfile: cleanProfile,
              lastSeenAt: Number.isFinite(Number(entry.lastSeenAt)) ? Number(entry.lastSeenAt) : Date.now(),
            });
          }
        }
      }
      log(`[roster] Loaded ${roster.size} encrypted roster entries.`);
    } catch (err) {
      logError('[roster] Failed to load roster file:', err.message);
    }
  }

  function saveRosterSync() {
    if (rosterSaveTimer) {
      clearTimeout(rosterSaveTimer);
      rosterSaveTimer = null;
    }
    if (!persistRoster) return;
    const tmp = `${rosterFile}.tmp`;
    try {
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      const list = Array.from(roster.values());
      fs.writeFileSync(tmp, JSON.stringify(list, null, 2), { encoding: 'utf-8', mode: 0o600 });
      fs.renameSync(tmp, rosterFile);
    } catch (err) {
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        // ignore
      }
      logError('[roster] Failed to save roster file:', err.message);
    }
  }

  function scheduleRosterSave() {
    if (!persistRoster || rosterSaveTimer) return;
    rosterSaveTimer = setTimeout(() => {
      rosterSaveTimer = null;
      saveRosterSync();
    }, 1500);
  }

  function getClientIp(req) {
    const remoteAddr = req.socket?.remoteAddress || 'unknown';
    if (trustProxy && isLoopbackAddress(remoteAddr)) {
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
    while (authFailures.size > maxAuthFailureEntries) {
      const oldest = authFailures.keys().next().value;
      if (oldest === undefined) break;
      authFailures.delete(oldest);
    }
  }

  function pruneStaleRoster(now = Date.now()) {
    if (!Number.isFinite(rosterTtlMs) || rosterTtlMs <= 0) return;
    let removed = false;
    for (const [id, rec] of roster.entries()) {
      if (!onlineSessions.has(id) && now - rec.lastSeenAt > rosterTtlMs) {
        roster.delete(id);
        removed = true;
      }
    }
    if (removed) {
      scheduleRosterSave();
    }
  }

  function isIpBlocked(ip) {
    const rec = authFailures.get(ip);
    if (!rec) return false;
    if (Date.now() > rec.resetAt) {
      authFailures.delete(ip);
      return false;
    }
    return rec.count >= authFailureBlockThreshold;
  }

  function recordAuthFailure(ip) {
    const now = Date.now();
    const rec = authFailures.get(ip);
    if (!rec || now > rec.resetAt) {
      if (authFailures.size >= maxAuthFailureEntries) {
        pruneAuthFailures(now);
      }
      authFailures.set(ip, { count: 1, resetAt: now + authFailureWindowMs });
    } else {
      rec.count += 1;
    }
  }

  function trackConnectionOpen(ip) {
    totalConnections += 1;
    connectionsByIp.set(ip, (connectionsByIp.get(ip) || 0) + 1);
  }

  function trackConnectionClose(ip) {
    totalConnections = Math.max(0, totalConnections - 1);
    const next = (connectionsByIp.get(ip) || 1) - 1;
    if (next <= 0) {
      connectionsByIp.delete(ip);
    } else {
      connectionsByIp.set(ip, next);
    }
  }

  function forceCloseSocket(ws, code, reason) {
    try {
      ws.close(code, reason);
    } catch {
      try {
        ws.terminate();
      } catch {
        // ignore
      }
      return;
    }
    setTimeout(() => {
      if (ws.readyState !== WebSocket.CLOSED) {
        try {
          ws.terminate();
        } catch {
          // ignore
        }
      }
    }, 1000).unref();
  }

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
        try {
          sess.ws.send(payload, () => {});
        } catch {
          // Handled on close
        }
      }
    }
  }

  // --- Stealth HTTP Server (Always returns 404 to browser/scanner probes) ---
  const server = http.createServer((_req, res) => {
    res.writeHead(404, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end('Not Found');
  });

  server.headersTimeout = 10000;
  server.requestTimeout = 10000;
  server.keepAliveTimeout = 5000;

  server.on('error', (err) => {
    logError('[qq-pet-relay] HTTP server error:', err.message);
  });

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: maxPayloadBytes,
  });

  wss.on('error', (err) => {
    logError('[qq-pet-relay] WebSocket server error:', err.message);
  });

  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {
      // Prevent unhandled socket errors from crashing the relay process
    });

    const urlPath = (req.url || '').split('?')[0].replace(/\/+$/, '') || '/';
    if (urlPath !== WS_PATH_NORMALIZED) {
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

    const ipCount = connectionsByIp.get(ip) || 0;
    if (ipCount >= maxConnectionsPerIp || totalConnections >= maxTotalConnections) {
      socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, ip);
    });
  });

  const WS_PATH_NORMALIZED = wsPath;

  wss.on('connection', (ws, _req, ip) => {
    trackConnectionOpen(ip);
    const nonce = crypto.randomBytes(32).toString('hex');
    let authedSession = null;
    let alive = true;
    let closed = false;

    const cleanupConnection = () => {
      if (closed) return;
      closed = true;
      clearTimeout(authTimer);
      trackConnectionClose(ip);
      if (authedSession && onlineSessions.get(authedSession.petId) === authedSession) {
        onlineSessions.delete(authedSession.petId);
        const rec = roster.get(authedSession.petId);
        if (rec) {
          rec.lastSeenAt = Date.now();
          scheduleRosterSave();
        }
        broadcastPeerUpdate(authedSession.petId);
      }
    };

    ws.on('pong', () => {
      alive = true;
      if (authedSession) authedSession.isAlive = true;
    });

    const authTimer = setTimeout(() => {
      if (!authedSession) {
        recordAuthFailure(ip);
        forceCloseSocket(ws, 4001, 'Auth timeout');
      }
    }, authTimeoutMs);

    // Step 1: Send random challenge nonce
    safeSend(ws, { type: 'challenge', nonce });

    ws.on('message', (rawBuf) => {
      let msg;
      try {
        msg = JSON.parse(rawBuf.toString('utf-8'));
      } catch {
        if (!authedSession) recordAuthFailure(ip);
        forceCloseSocket(ws, 4000, 'Invalid JSON');
        return;
      }
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

      // --- Unauthenticated state: ONLY accept 'auth' ---
      if (!authedSession) {
        if (msg.type !== 'auth') {
          recordAuthFailure(ip);
          forceCloseSocket(ws, 4001, 'Unauthorized');
          return;
        }
        clearTimeout(authTimer);

        const { petId, identityPubKey, ephemeralPubKey, ephemeralSig, encryptedProfile, proof } = msg;
        const cleanProfile = sanitizeEncryptedProfile(encryptedProfile);

        if (
          !isValidHexProof(proof) ||
          !verifyIdentityAndEphemeral(petId, identityPubKey, ephemeralPubKey, ephemeralSig) ||
          !cleanProfile
        ) {
          recordAuthFailure(ip);
          safeSend(ws, { type: 'auth_error', reason: 'invalid_payload' });
          forceCloseSocket(ws, 4003, 'Invalid auth payload');
          return;
        }

        // Verify Challenge-Response HMAC
        const expectedProof = crypto
          .createHmac('sha256', serverAuthKey)
          .update(`${nonce}|${petId}|${identityPubKey}|${ephemeralPubKey}`)
          .digest('hex');

        const proofBuf = Buffer.from(proof, 'hex');
        const expectedBuf = Buffer.from(expectedProof, 'hex');
        if (proofBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(proofBuf, expectedBuf)) {
          recordAuthFailure(ip);
          safeSend(ws, { type: 'auth_error', reason: 'bad_passphrase' });
          forceCloseSocket(ws, 4003, 'Bad passphrase');
          return;
        }

        // Prevent identity hijacking if petId already exists in roster
        const existing = roster.get(petId);
        if (existing && existing.identityPubKey !== identityPubKey) {
          recordAuthFailure(ip);
          safeSend(ws, { type: 'auth_error', reason: 'identity_mismatch' });
          forceCloseSocket(ws, 4003, 'Identity mismatch');
          return;
        }

        if (!existing && roster.size >= maxRosterEntries) {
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
            forceCloseSocket(ws, 4008, 'Roster full');
            return;
          }
        }

        // Replace previous active socket for the same petId if any
        const prevSession = onlineSessions.get(petId);
        if (prevSession && prevSession.ws !== ws) {
          forceCloseSocket(prevSession.ws, 4002, 'Replaced by newer session');
          onlineSessions.delete(petId);
        }

        const now = Date.now();
        roster.set(petId, {
          petId,
          identityPubKey,
          encryptedProfile: cleanProfile,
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
      // Rate limit: max N packets per window (default 25 / 10s)
      const now = Date.now();
      authedSession.msgTimestamps = authedSession.msgTimestamps.filter(
        (t) => now - t < sessionRateLimitWindowMs
      );
      if (authedSession.msgTimestamps.length >= sessionRateLimitMax) {
        safeSend(ws, { type: 'error', reason: 'rate_limited' });
        return;
      }
      authedSession.msgTimestamps.push(now);

      if (msg.type === 'profile_update') {
        const cleanProfile = sanitizeEncryptedProfile(msg.encryptedProfile);
        if (!cleanProfile) return;
        const rec = roster.get(authedSession.petId);
        if (rec) {
          rec.encryptedProfile = cleanProfile;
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
          !PET_ID_REGEX.test(to) ||
          typeof msgId !== 'string' ||
          msgId.length === 0 ||
          msgId.length > 128 ||
          typeof fromEphemeralPub !== 'string' ||
          fromEphemeralPub !== authedSession.ephemeralPubKey ||
          !isValidBase64(iv, 40) ||
          !isValidBase64(tag, 40) ||
          !isValidBase64(ciphertext, 8192) ||
          !isValidBase64(sig, 256)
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
        if (
          typeof toEphemeralPub === 'string' &&
          toEphemeralPub.length <= 256 &&
          toEphemeralPub !== targetSession.ephemeralPubKey
        ) {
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

    ws.on('close', cleanupConnection);
    ws.on('error', () => {
      // Handled via close
    });
  });

  // Heartbeat sweep to clean dead/sleeping clients, expired rate-limit records, and stale offline roster entries
  const heartbeatTimer = setInterval(() => {
    const now = Date.now();
    pruneAuthFailures(now);
    pruneStaleRoster(now);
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
  }, heartbeatIntervalMs);
  heartbeatTimer.unref();

  server.on('close', () => {
    clearInterval(heartbeatTimer);
  });

  function start() {
    loadRoster();
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        const addr = server.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : port;
        log(
          `[qq-pet-relay] Listening on ${host}:${actualPort} (WS path: ${wsPath}, stealth HTTP 404 enabled)`
        );
        resolve({ host, port: actualPort, wsPath });
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, host);
    });
  }

  function close() {
    clearInterval(heartbeatTimer);
    if (rosterSaveTimer) {
      clearTimeout(rosterSaveTimer);
      rosterSaveTimer = null;
    }
    for (const sess of onlineSessions.values()) {
      const rec = roster.get(sess.petId);
      if (rec) rec.lastSeenAt = Date.now();
    }
    for (const ws of wss.clients) {
      try {
        ws.close(1001, 'Server restarting');
      } catch {
        // ignore
      }
    }
    saveRosterSync();
    return new Promise((resolve) => {
      server.close(() => resolve());
      setTimeout(() => {
        for (const ws of wss.clients) {
          try {
            ws.terminate();
          } catch {
            // ignore
          }
        }
        resolve();
      }, 1500).unref();
    });
  }

  return {
    server,
    wss,
    start,
    close,
    getStats: () => ({
      rosterSize: roster.size,
      onlineCount: onlineSessions.size,
      totalConnections,
      trackedIps: connectionsByIp.size,
      authFailureCount: authFailures.size,
    }),
  };
}

module.exports = {
  createRelayServer,
  deriveAuthKeyFromPassphrase,
  computePetId,
  isValidHexProof,
  verifyIdentityAndEphemeral,
  verifyEncryptedProfile,
  sanitizeEncryptedProfile,
};

// --- Direct CLI execution ---
if (require.main === module) {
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

  let relay;
  try {
    relay = createRelayServer();
  } catch (err) {
    console.error(`[fatal] ${err.message}`);
    process.exit(1);
  }

  let shuttingDown = false;
  function handleShutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[qq-pet-relay] Received ${signal}, flushing roster and shutting down...`);
    relay.close().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  }

  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
  process.on('SIGINT', () => handleShutdown('SIGINT'));

  relay.start().catch((err) => {
    console.error('[fatal] Failed to start relay server:', err.message);
    process.exit(1);
  });
}
