'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const WebSocket = require('ws');

const {
  createRelayServer,
  deriveAuthKeyFromPassphrase,
  isValidHexProof,
  sanitizeEncryptedProfile,
} = require('../server/index');
const {
  createSocialIdentity,
  E2EESocialService,
} = require('../dist-electron/socialService');
const {
  derivePassphraseKeys,
  encryptProfile,
  generateSignedEphemeral,
} = require('../dist-electron/e2eeCrypto');

function makePetStats(name, gender = 'boy') {
  return {
    name,
    gender,
    level: 2,
    exp: 10,
    hunger: 80,
    cleanliness: 85,
    mood: 90,
    energy: 88,
    health: 100,
    intelligence: 12,
    charm: 14,
    coins: 200,
    activity: 'idle',
    activityEndsAt: null,
    ownedAccessories: ['crown'],
    equippedAccessory: 'crown',
    inventory: { fish: 2 },
    lastCheckInDate: null,
    checkInStreak: 0,
    lastTickAt: Date.now(),
    createdAt: Date.now(),
  };
}

function httpGet(port, urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: urlPath }, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => resolve({ statusCode: res.statusCode, body, headers: res.headers }));
    });
    req.on('error', reject);
  });
}

function waitFor(predicate, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      if (predicate()) return resolve();
      if (Date.now() - start > timeoutMs) {
        return reject(new Error('Timed out waiting for condition'));
      }
      setTimeout(check, 25);
    };
    check();
  });
}

test('relay helper validators reject malformed proofs and strip extra profile keys', () => {
  assert.equal(isValidHexProof('a'.repeat(64)), true);
  assert.equal(isValidHexProof('a'.repeat(63)), false);
  assert.equal(isValidHexProof('g'.repeat(64)), false);
  assert.equal(isValidHexProof('a'.repeat(64) + 'zzzz'), false);

  const { rosterKey } = derivePassphraseKeys('test-pass');
  const id = createSocialIdentity();
  const validBox = encryptProfile(
    { name: 'Pet', gender: 'boy', level: 1, equippedAccessory: null, activity: 'idle' },
    rosterKey,
    id.petId
  );

  // Extra injected field must be stripped
  const cleaned = sanitizeEncryptedProfile({ ...validBox, evilPayload: 'X'.repeat(5000) });
  assert.deepEqual(Object.keys(cleaned).sort(), ['data', 'iv', 'tag']);

  // Short tag must fail
  assert.equal(
    sanitizeEncryptedProfile({ ...validBox, tag: Buffer.alloc(8).toString('base64') }),
    null
  );
});

test('relay server stealth HTTP 404, E2EE 2-client messaging, offline rejection, and key-rotation retry', async () => {
  const passphrase = 'integration-friends-passphrase';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qq-pet-relay-'));
  const relay = createRelayServer({
    host: '127.0.0.1',
    port: 0,
    passphrase,
    dataDir: tmpDir,
    silent: true,
    heartbeatIntervalMs: 60000,
  });

  const { port } = await relay.start();
  const serverUrl = `ws://127.0.0.1:${port}/ws`;

  const aliceId = createSocialIdentity();
  const bobId = createSocialIdentity();
  const bobIncoming = [];

  const alice = new E2EESocialService(aliceId, {
    onStateChange: () => {},
    onIncoming: () => {},
  });
  const bob = new E2EESocialService(bobId, {
    onStateChange: () => {},
    onIncoming: (evt) => bobIncoming.push(evt),
  });

  try {
    // 1. Stealth HTTP probe returns 404 Not Found with nosniff header
    const httpRes = await httpGet(port, '/');
    assert.equal(httpRes.statusCode, 404);
    assert.equal(httpRes.body, 'Not Found');
    assert.equal(httpRes.headers['x-content-type-options'], 'nosniff');

    // 2. Both clients connect and see each other in the encrypted roster
    const [resA, resB] = await Promise.all([
      alice.connect(
        { serverUrl, passphrase, autoConnect: true, bubbleNotify: true },
        makePetStats('AlicePet', 'girl')
      ),
      bob.connect(
        { serverUrl, passphrase, autoConnect: true, bubbleNotify: true },
        makePetStats('BobPet', 'boy')
      ),
    ]);
    assert.equal(resA.ok, true);
    assert.equal(resB.ok, true);

    await waitFor(() => alice.getSnapshot().peers.some((p) => p.petId === bobId.petId && p.online));
    const bobPeerView = alice.getSnapshot().peers.find((p) => p.petId === bobId.petId);
    assert.equal(bobPeerView.profile.name, 'BobPet');
    assert.equal(bobPeerView.profile.equippedAccessory, 'crown');

    // 3. End-to-end encrypted text, poke, and feed gift
    const sendTextRes = await alice.sendText(bobId.petId, 'Secret whisper from Alice!');
    assert.equal(sendTextRes.ok, true);
    assert.equal(sendTextRes.status, 'delivered');

    const sendPokeRes = await alice.sendPoke(bobId.petId);
    assert.equal(sendPokeRes.ok, true);

    const sendFeedRes = await alice.sendFeed(bobId.petId, {
      itemId: 'fish',
      itemName: 'Crispy Fish',
      itemEmoji: '🐟',
      hunger: 36,
      mood: 12,
    });
    assert.equal(sendFeedRes.ok, true);

    await waitFor(() => bobIncoming.length === 3);
    assert.equal(bobIncoming[0].message.kind, 'text');
    assert.equal(bobIncoming[0].message.text, 'Secret whisper from Alice!');
    assert.equal(bobIncoming[1].message.kind, 'poke');
    assert.equal(bobIncoming[2].message.kind, 'feed');
    assert.equal(bobIncoming[2].feedGift.itemName, 'Crispy Fish');

    // 4. Bob reconnects (rotates ephemeral X25519 key) -> Alice auto-recovers and delivers
    bob.disconnect();
    await waitFor(() => alice.getSnapshot().peers.some((p) => p.petId === bobId.petId && !p.online));

    // Offline delivery strictly rejected (zero message storage)
    const offlineRes = await alice.sendText(bobId.petId, 'Should not be stored');
    assert.equal(offlineRes.ok, false);
    assert.equal(offlineRes.status, 'offline');

    const reconnectRes = await bob.connect(
      { serverUrl, passphrase, autoConnect: true, bubbleNotify: true },
      makePetStats('BobPet', 'boy')
    );
    assert.equal(reconnectRes.ok, true);
    await waitFor(() => alice.getSnapshot().peers.some((p) => p.petId === bobId.petId && p.online));

    const postRotateRes = await alice.sendText(bobId.petId, 'After key rotation!');
    assert.equal(postRotateRes.ok, true);
    await waitFor(() => bobIncoming.length === 4);
    assert.equal(bobIncoming[3].message.text, 'After key rotation!');
  } finally {
    alice.disconnect();
    bob.disconnect();
    await waitFor(() => relay.getStats().onlineCount === 0 && relay.getStats().totalConnections === 0);
    await relay.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('relay server enforces auth failure lockout, connection caps, and DM ephemeral key binding', async () => {
  const passphrase = 'strict-relay-passphrase';
  const authKey = deriveAuthKeyFromPassphrase(passphrase);
  const { rosterKey } = derivePassphraseKeys(passphrase);

  const relay = createRelayServer({
    host: '127.0.0.1',
    port: 0,
    authKey,
    persistRoster: false,
    silent: true,
    authFailureBlockThreshold: 3,
    maxConnectionsPerIp: 2,
    sessionRateLimitMax: 4,
    sessionRateLimitWindowMs: 10000,
    heartbeatIntervalMs: 60000,
  });

  const { port } = await relay.start();
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  try {
    // 1. Per-IP concurrent connection limit (max 2; 3rd gets 429)
    const hold1 = new WebSocket(wsUrl);
    const hold2 = new WebSocket(wsUrl);
    await Promise.all([
      new Promise((r) => hold1.once('open', r)),
      new Promise((r) => hold2.once('open', r)),
    ]);

    const thirdStatus = await new Promise((resolve) => {
      const ws3 = new WebSocket(wsUrl);
      ws3.once('unexpected-response', (_req, res) => resolve(res.statusCode));
      ws3.once('open', () => {
        ws3.close();
        resolve(101);
      });
    });
    assert.equal(thirdStatus, 429);

    hold1.close();
    hold2.close();
    await waitFor(() => relay.getStats().totalConnections === 0);

    // 2. Authenticated session: rate limiting & spoofed fromEphemeralPub dropped
    const id = createSocialIdentity();
    const eph = generateSignedEphemeral(id);
    const profile = encryptProfile(
      { name: 'Tester', gender: 'boy', level: 1, equippedAccessory: null, activity: 'idle' },
      rosterKey,
      id.petId
    );

    const client = new WebSocket(wsUrl);
    const received = [];
    client.on('message', (raw) => received.push(JSON.parse(raw.toString('utf-8'))));

    await waitFor(() => received.some((m) => m.type === 'challenge'));
    const nonce = received.find((m) => m.type === 'challenge').nonce;
    const proof = crypto
      .createHmac('sha256', authKey)
      .update(`${nonce}|${id.petId}|${id.identityPubKey}|${eph.ephemeralPubB64}`)
      .digest('hex');

    client.send(
      JSON.stringify({
        type: 'auth',
        petId: id.petId,
        identityPubKey: id.identityPubKey,
        ephemeralPubKey: eph.ephemeralPubB64,
        ephemeralSig: eph.ephemeralSigB64,
        encryptedProfile: { ...profile, injectedJunk: 'should-be-stripped' },
        proof,
      })
    );

    await waitFor(() => received.some((m) => m.type === 'roster'));
    const rosterMsg = received.find((m) => m.type === 'roster');
    assert.equal(rosterMsg.peers[0].encryptedProfile.injectedJunk, undefined);

    // Send spoofed DM with wrong fromEphemeralPub -> must be dropped (no ack)
    client.send(
      JSON.stringify({
        type: 'dm',
        to: '0123456789abcdef',
        msgId: 'spoof-1',
        fromEphemeralPub: 'AAAA',
        iv: Buffer.alloc(12).toString('base64'),
        tag: Buffer.alloc(16).toString('base64'),
        ciphertext: Buffer.from('abc').toString('base64'),
        sig: Buffer.alloc(64).toString('base64'),
      })
    );

    // Trigger rate limit (4 allowed, 5th returns rate_limited)
    for (let i = 0; i < 4; i++) {
      client.send(JSON.stringify({ type: 'ping' }));
    }
    await waitFor(() => received.some((m) => m.type === 'error' && m.reason === 'rate_limited'));
    assert.equal(
      received.some((m) => m.type === 'ack' && m.msgId === 'spoof-1'),
      false
    );

    client.close();
    await waitFor(() => relay.getStats().totalConnections === 0);

    // 3. Repeated bad auth attempts trigger per-IP lockout (429)
    for (let attempt = 0; attempt < 3; attempt++) {
      await new Promise((resolve) => {
        const badWs = new WebSocket(wsUrl);
        badWs.on('message', () => {
          badWs.send('not-json');
        });
        badWs.once('close', resolve);
      });
    }

    const blockedStatus = await new Promise((resolve) => {
      const wsBlocked = new WebSocket(wsUrl);
      wsBlocked.once('unexpected-response', (_req, res) => resolve(res.statusCode));
      wsBlocked.once('open', () => {
        wsBlocked.close();
        resolve(101);
      });
    });
    assert.equal(blockedStatus, 429);
  } finally {
    await relay.close();
  }
});
